const mongoose = require('mongoose');
const { MOVEMENT_TYPES } = require('../utils/constants');

// Immutable ledger: EVERY stock change creates one of these.
// `change` is signed (+10 in, -3 out); `balanceAfter` is the stock after the change.
const stockMovementSchema = new mongoose.Schema(
  {
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    type: { type: String, enum: MOVEMENT_TYPES, required: true },
    change: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    unitCost: { type: Number, default: 0 }, // paise
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
    reference: { type: String, trim: true, maxlength: 80 },
    reason: { type: String, trim: true, maxlength: 200 },
    notes: { type: String, trim: true, maxlength: 500 },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale' },
    purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder' },
  },
  { timestamps: true }
);

stockMovementSchema.index({ business: 1, createdAt: -1 });
stockMovementSchema.index({ business: 1, product: 1, createdAt: -1 });
stockMovementSchema.index({ business: 1, type: 1 });

module.exports = mongoose.model('StockMovement', stockMovementSchema);
