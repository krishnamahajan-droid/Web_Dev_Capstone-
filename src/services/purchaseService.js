const Product = require('../models/Product');
const Supplier = require('../models/Supplier');
const PurchaseOrder = require('../models/PurchaseOrder');
const stockService = require('./stockService');
const emitter = require('../events/eventEmitter');
const { nextPONumber } = require('../utils/generateInvoice');
const { withTransaction } = require('../utils/transaction');
const { ApiError } = require('../utils/apiResponse');

const TRANSITIONS = {
  DRAFT: ['ORDERED', 'CANCELLED'],
  ORDERED: ['CANCELLED'],
  PARTIALLY_RECEIVED: ['CANCELLED'],
  RECEIVED: [],
  CANCELLED: [],
};

// Validates supplier/products belong to this business and builds item snapshots
async function buildItems(businessId, supplierId, items) {
  const supplier = await Supplier.findOne({ _id: supplierId, business: businessId });
  if (!supplier) throw new ApiError(404, 'Supplier not found');

  const ids = [...new Set(items.map((i) => String(i.product)))];
  if (ids.length !== items.length) throw new ApiError(400, 'Each product can appear only once in an order');
  const products = await Product.find({ _id: { $in: ids }, business: businessId });
  if (products.length !== ids.length) throw new ApiError(404, 'One or more products were not found');

  const byId = new Map(products.map((p) => [String(p._id), p]));
  const poItems = items.map((i) => {
    const p = byId.get(String(i.product));
    return { product: p._id, name: p.name, sku: p.sku, quantity: Number(i.quantity), unitCost: Math.round(Number(i.unitCost ?? p.costPrice)), receivedQuantity: 0 };
  });
  const totalAmount = poItems.reduce((s, i) => s + i.quantity * i.unitCost, 0);
  return { poItems, totalAmount };
}

async function createPO({ businessId, user, supplier, items, expectedDate, notes, status = 'DRAFT' }) {
  if (!['DRAFT', 'ORDERED'].includes(status)) throw new ApiError(400, 'New orders must be DRAFT or ORDERED');
  const { poItems, totalAmount } = await buildItems(businessId, supplier, items);
  const poNumber = await nextPONumber(businessId);
  const po = await PurchaseOrder.create({
    business: businessId, poNumber, supplier, items: poItems, totalAmount, status, expectedDate, notes, createdBy: user._id,
  });
  emitter.safeEmit('purchaseUpdated', { purchaseOrder: po });
  return po;
}

// Only DRAFT orders can be edited
async function updatePO({ businessId, poId, supplier, items, expectedDate, notes }) {
  const po = await PurchaseOrder.findOne({ _id: poId, business: businessId });
  if (!po) throw new ApiError(404, 'Purchase order not found');
  if (po.status !== 'DRAFT') throw new ApiError(409, 'Only draft orders can be edited');
  if (supplier || items) {
    const { poItems, totalAmount } = await buildItems(businessId, supplier || po.supplier, items || po.items.map((i) => ({ product: i.product, quantity: i.quantity, unitCost: i.unitCost })));
    po.items = poItems;
    po.totalAmount = totalAmount;
    if (supplier) po.supplier = supplier;
  }
  if (expectedDate !== undefined) po.expectedDate = expectedDate;
  if (notes !== undefined) po.notes = notes;
  await po.save();
  return po;
}

async function setStatus({ businessId, poId, status }) {
  const po = await PurchaseOrder.findOne({ _id: poId, business: businessId });
  if (!po) throw new ApiError(404, 'Purchase order not found');
  if (!TRANSITIONS[po.status].includes(status)) {
    throw new ApiError(409, `Cannot change status from ${po.status} to ${status}`);
  }
  po.status = status;
  await po.save();
  emitter.safeEmit('purchaseUpdated', { purchaseOrder: po });
  return po;
}

// receipts: [{ product, quantity }]. Empty/omitted = receive everything still outstanding.
async function receiveStock({ businessId, poId, user, receipts }) {
  const applied = [];
  let po;
  try {
    po = await withTransaction(async (session) => {
      const order = await PurchaseOrder.findOne({ _id: poId, business: businessId }).session(session);
      if (!order) throw new ApiError(404, 'Purchase order not found');
      if (!['ORDERED', 'PARTIALLY_RECEIVED'].includes(order.status)) {
        throw new ApiError(409, `Cannot receive stock for an order that is ${order.status}`);
      }

      const lines = receipts && receipts.length
        ? receipts
        : order.items.map((i) => ({ product: i.product, quantity: i.quantity - i.receivedQuantity })).filter((l) => l.quantity > 0);

      const toApply = [];
      for (const line of lines) {
        const item = order.items.find((i) => String(i.product) === String(line.product));
        if (!item) throw new ApiError(400, 'Product is not part of this order');
        const qty = Number(line.quantity);
        if (!Number.isInteger(qty) || qty < 1) throw new ApiError(400, 'Received quantity must be a positive whole number');
        if (qty > item.quantity - item.receivedQuantity) {
          throw new ApiError(400, `Cannot receive more than ordered for "${item.name}"`);
        }
        item.receivedQuantity += qty;
        toApply.push({ item, qty });
      }
      if (toApply.length === 0) throw new ApiError(400, 'Nothing to receive');

      const allDone = order.items.every((i) => i.receivedQuantity >= i.quantity);
      order.status = allDone ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
      if (allDone) order.receivedAt = new Date();
      // Claim first: optimistic concurrency makes a concurrent double-receive fail here
      await order.save({ session });

      for (const { item, qty } of toApply) {
        applied.push(await stockService.applyMovement({
          business: businessId, productId: item.product, change: qty, type: 'PURCHASE', userId: user._id,
          unitCost: item.unitCost, supplier: order.supplier, reference: order.poNumber, purchaseOrder: order._id, session,
        }));
      }
      return order;
    });
  } catch (err) {
    if (!require('../config/env').useTransactions) await stockService.rollbackMovements(applied);
    if (err.name === 'VersionError') throw new ApiError(409, 'This order was changed by someone else. Please reload and retry.');
    throw err;
  }

  stockService.publishStockUpdates(applied);
  emitter.safeEmit('purchaseReceived', { purchaseOrder: po });
  emitter.safeEmit('purchaseUpdated', { purchaseOrder: po });
  return po;
}

module.exports = { createPO, updatePO, setStatus, receiveStock };
