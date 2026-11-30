const mongoose = require('mongoose');
const { PAYMENT_METHODS } = require('../utils/constants');

// Items store a SNAPSHOT of name/sku/price at the time of sale, so old invoices
// stay correct even if the product is edited or deleted later.
const saleItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    sku: { type: String },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category' },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    costPrice: { type: Number, default: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const saleSchema = new mongoose.Schema(
  {
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    invoiceNumber: { type: String, required: true },
    items: { type: [saleItemSchema], validate: [(v) => v.length > 0, 'A sale needs at least one item'] },
    subtotal: { type: Number, required: true },
    discountTotal: { type: Number, default: 0 },
    taxPercent: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    grandTotal: { type: Number, required: true },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, default: 'CASH' },
    customer: {
      name: { type: String, trim: true },
      phone: { type: String, trim: true },
      email: { type: String, trim: true },
    },
    notes: { type: String, trim: true, maxlength: 500 },
    status: { type: String, enum: ['COMPLETED', 'CANCELLED', 'REFUNDED'], default: 'COMPLETED' },
    soldBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    cancelledAt: Date,
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    cancelReason: { type: String, trim: true },
  },
  { timestamps: true }
);

saleSchema.index({ business: 1, invoiceNumber: 1 }, { unique: true });
saleSchema.index({ business: 1, createdAt: -1 });
saleSchema.index({ business: 1, soldBy: 1, createdAt: -1 });
saleSchema.index({ business: 1, 'items.product': 1 });

module.exports = mongoose.model('Sale', saleSchema);
