const mongoose = require('mongoose');
const { PO_STATUSES } = require('../utils/constants');

const poItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    name: String,
    sku: String,
    quantity: { type: Number, required: true, min: 1 },
    unitCost: { type: Number, required: true, min: 0 }, // paise
    receivedQuantity: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const purchaseOrderSchema = new mongoose.Schema(
  {
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    poNumber: { type: String, required: true },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', required: true },
    items: { type: [poItemSchema], validate: [(v) => v.length > 0, 'A purchase order needs at least one item'] },
    status: { type: String, enum: PO_STATUSES, default: 'DRAFT' },
    totalAmount: { type: Number, default: 0 },
    expectedDate: Date,
    notes: { type: String, trim: true, maxlength: 500 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    receivedAt: Date,
  },
  { timestamps: true, optimisticConcurrency: true } // guards against double-receiving
);

purchaseOrderSchema.index({ business: 1, poNumber: 1 }, { unique: true });
purchaseOrderSchema.index({ business: 1, supplier: 1, createdAt: -1 });
purchaseOrderSchema.index({ business: 1, status: 1 });

module.exports = mongoose.model('PurchaseOrder', purchaseOrderSchema);
