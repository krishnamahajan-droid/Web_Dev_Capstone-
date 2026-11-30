const mongoose = require('mongoose');

// A Business is a "tenant". Every other document stores a `business` ObjectId,
// which is how each company's data stays separate from the others.
const businessSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Business name is required'], trim: true, maxlength: 120 },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    address: { type: String, trim: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    currency: { type: String, default: 'INR' },
    currencySymbol: { type: String, default: '₹' },
    settings: {
      defaultLowStockThreshold: { type: Number, default: 10, min: 0 },
      taxRatePercent: { type: Number, default: 0, min: 0, max: 100 },
      invoicePrefix: { type: String, default: 'INV', trim: true, maxlength: 10 },
      notifications: {
        inApp: { type: Boolean, default: true },
        email: { type: Boolean, default: false },
      },
    },
    // Running counters for invoice / PO numbers (incremented atomically with $inc)
    counters: {
      invoice: { type: Number, default: 0 },
      purchaseOrder: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Business', businessSchema);
