const mongoose = require('mongoose');
const Product = require('../models/Product');
const Sale = require('../models/Sale');
const Business = require('../models/Business');
const stockService = require('./stockService');
const emitter = require('../events/eventEmitter');
const { nextInvoiceNumber } = require('../utils/generateInvoice');
const { withTransaction } = require('../utils/transaction');
const { percentOf } = require('../utils/money');
const { ApiError } = require('../utils/apiResponse');

// items: [{ product: id, quantity }]  (prices ALWAYS come from the database, never the client)
async function createSale({ businessId, user, items, discountPercent = 0, discountAmount = 0, taxPercent, paymentMethod, customer, notes }) {
  // 1. Merge duplicate lines of the same product
  const merged = new Map();
  for (const it of items) {
    const key = String(it.product);
    merged.set(key, (merged.get(key) || 0) + Number(it.quantity));
  }

  // 2. Load products of THIS business only
  const products = await Product.find({ _id: { $in: [...merged.keys()] }, business: businessId });
  if (products.length !== merged.size) throw new ApiError(404, 'One or more products were not found');

  // 3. Friendly pre-check (the atomic update in stockService is the real guard)
  for (const p of products) {
    const qty = merged.get(String(p._id));
    if (!Number.isInteger(qty) || qty < 1) throw new ApiError(400, `Invalid quantity for "${p.name}"`);
    if (p.stock < qty) throw new ApiError(409, `Insufficient stock for "${p.name}". Available: ${p.stock}`);
  }

  // 4. Calculate money (all integers, in paise)
  const saleItems = products.map((p) => {
    const quantity = merged.get(String(p._id));
    return {
      product: p._id, name: p.name, sku: p.sku, category: p.category, quantity,
      unitPrice: p.sellingPrice, costPrice: p.costPrice, lineTotal: p.sellingPrice * quantity,
    };
  });
  const subtotal = saleItems.reduce((sum, i) => sum + i.lineTotal, 0);
  const discountTotal = Math.min(subtotal, percentOf(subtotal, discountPercent) + Math.round(discountAmount));
  const business = await Business.findById(businessId).select('settings');
  const taxPct = taxPercent !== undefined ? taxPercent : business.settings.taxRatePercent;
  const taxAmount = percentOf(subtotal - discountTotal, taxPct);
  const grandTotal = subtotal - discountTotal + taxAmount;

  const invoiceNumber = await nextInvoiceNumber(businessId);
  const saleId = new mongoose.Types.ObjectId();

  // 5. Deduct stock + create the sale together
  const applied = [];
  let sale;
  try {
    sale = await withTransaction(async (session) => {
      for (const item of saleItems) {
        const r = await stockService.applyMovement({
          business: businessId, productId: item.product, change: -item.quantity, type: 'SALE',
          userId: user._id, reference: invoiceNumber, sale: saleId, session,
        });
        applied.push(r);
      }
      const [created] = await Sale.create([{
        _id: saleId, business: businessId, invoiceNumber, items: saleItems, subtotal, discountTotal,
        taxPercent: taxPct, taxAmount, grandTotal, paymentMethod, customer, notes, soldBy: user._id,
      }], { session });
      return created;
    });
  } catch (err) {
    // Without a DB transaction we undo manually; with one MongoDB already rolled back
    if (!require('../config/env').useTransactions) await stockService.rollbackMovements(applied);
    throw err;
  }

  stockService.publishStockUpdates(applied);
  emitter.safeEmit('saleCreated', { sale });
  return sale;
}

// Cancel or refund a COMPLETED sale and put the stock back
async function cancelSale({ businessId, saleId, user, status = 'CANCELLED', reason }) {
  if (!['CANCELLED', 'REFUNDED'].includes(status)) throw new ApiError(400, 'Status must be CANCELLED or REFUNDED');

  // Claim the sale atomically: a second concurrent request will get null and fail
  const sale = await Sale.findOneAndUpdate(
    { _id: saleId, business: businessId, status: 'COMPLETED' },
    { $set: { status, cancelledAt: new Date(), cancelledBy: user._id, cancelReason: reason } },
    { new: true }
  );
  if (!sale) {
    const exists = await Sale.exists({ _id: saleId, business: businessId });
    throw new ApiError(exists ? 409 : 404, exists ? 'Sale is already cancelled or refunded' : 'Sale not found');
  }

  const existing = await Product.find({ _id: { $in: sale.items.map((i) => i.product) }, business: businessId }).select('_id');
  const existingIds = new Set(existing.map((p) => String(p._id)));
  const applied = [];
  try {
    await withTransaction(async (session) => {
      for (const item of sale.items) {
        if (!existingIds.has(String(item.product))) continue; // product was deleted meanwhile
        applied.push(await stockService.applyMovement({
          business: businessId, productId: item.product, change: item.quantity, type: 'RETURN',
          userId: user._id, reference: sale.invoiceNumber, sale: sale._id, reason: reason || `Sale ${status.toLowerCase()}`, session,
        }));
      }
    });
  } catch (err) {
    if (!require('../config/env').useTransactions) await stockService.rollbackMovements(applied);
    await Sale.updateOne({ _id: sale._id }, { $set: { status: 'COMPLETED' }, $unset: { cancelledAt: 1, cancelledBy: 1, cancelReason: 1 } });
    throw err;
  }

  stockService.publishStockUpdates(applied);
  emitter.safeEmit('saleCancelled', { sale });
  return sale;
}

module.exports = { createSale, cancelSale };
