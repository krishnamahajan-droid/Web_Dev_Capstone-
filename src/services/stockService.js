// The ONLY place where Product.stock is changed.
//
// Overselling protection: a stock-out uses ONE atomic update with the condition
// `stock >= quantity`. MongoDB applies it as a single operation, so two cashiers
// selling the last item at the same time cannot both succeed.
const Product = require('../models/Product');
const StockMovement = require('../models/StockMovement');
const emitter = require('../events/eventEmitter');
const { ApiError } = require('../utils/apiResponse');

async function applyMovement({
  business, productId, change, type, userId,
  unitCost = 0, supplier, reference, reason, notes, sale, purchaseOrder, session = null,
}) {
  if (!Number.isInteger(change) || change === 0) {
    throw new ApiError(400, 'Quantity must be a non-zero whole number');
  }

  const filter = { _id: productId, business }; // business filter = data isolation
  if (change < 0) filter.stock = { $gte: -change }; // never go below zero

  const updated = await Product.findOneAndUpdate(filter, { $inc: { stock: change } }, { new: true, session });

  if (!updated) {
    const existing = await Product.findOne({ _id: productId, business }).select('name stock').session(session);
    if (!existing) throw new ApiError(404, 'Product not found');
    throw new ApiError(409, `Insufficient stock for "${existing.name}". Available: ${existing.stock}`);
  }

  const [movement] = await StockMovement.create(
    [{
      business, product: productId, type, change, balanceAfter: updated.stock,
      unitCost, supplier, reference, reason, notes, performedBy: userId, sale, purchaseOrder,
    }],
    { session }
  );

  return { product: updated, movement, previousStock: updated.stock - change };
}

// Used when NOT running inside a DB transaction: undo movements already applied
async function rollbackMovements(applied) {
  for (const r of applied) {
    await Product.updateOne({ _id: r.product._id, business: r.product.business }, { $inc: { stock: -r.movement.change } });
    await StockMovement.deleteOne({ _id: r.movement._id });
  }
}

// Announce stock changes (after success) so listeners can notify clients/alerts
function publishStockUpdates(results) {
  results.forEach((r) =>
    emitter.safeEmit('stockUpdated', { product: r.product, previousStock: r.previousStock, movement: r.movement })
  );
}

module.exports = { applyMovement, rollbackMovements, publishStockUpdates };
