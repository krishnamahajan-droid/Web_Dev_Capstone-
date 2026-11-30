const mongoose = require('mongoose');

const supplierSchema = new mongoose.Schema(
  {
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    name: { type: String, required: [true, 'Supplier name is required'], trim: true, maxlength: 120 },
    companyName: { type: String, trim: true, maxlength: 120 },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    address: { type: String, trim: true, maxlength: 300 },
    contactPerson: { type: String, trim: true, maxlength: 80 },
  },
  { timestamps: true }
);

supplierSchema.index({ business: 1, name: 1 });

module.exports = mongoose.model('Supplier', supplierSchema);
