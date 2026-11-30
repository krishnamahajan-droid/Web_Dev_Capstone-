const mongoose = require('mongoose');

const isInt = { validator: Number.isInteger, message: '{PATH} must be a whole number' };

const productSchema = new mongoose.Schema(
  {
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    name: { type: String, required: [true, 'Product name is required'], trim: true, maxlength: 150 },
    sku: { type: String, required: [true, 'SKU is required'], trim: true, uppercase: true, maxlength: 50 },
    barcode: { type: String, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 1000 },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category' },
    supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
    // Prices in integer paise
    sellingPrice: { type: Number, required: [true, 'Selling price is required'], min: 0, validate: isInt },
    costPrice: { type: Number, default: 0, min: 0, validate: isInt },
    // Stock can only change through stockService (never via product-edit requests)
    stock: { type: Number, default: 0, min: [0, 'Stock cannot be negative'], validate: isInt },
    minStockThreshold: { type: Number, default: 10, min: 0, validate: isInt },
    unit: { type: String, default: 'pcs', trim: true, maxlength: 20 },
    imageUrl: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

// Duplicate SKUs are prevented per business (same SKU allowed in other businesses)
productSchema.index({ business: 1, sku: 1 }, { unique: true });
productSchema.index({ business: 1, category: 1 });
productSchema.index({ business: 1, supplier: 1 });
productSchema.index({ business: 1, stock: 1 });
productSchema.index({ business: 1, name: 1 });

// Computed field: OUT_OF_STOCK / LOW_STOCK / IN_STOCK
productSchema.virtual('stockStatus').get(function () {
  if (this.stock <= 0) return 'OUT_OF_STOCK';
  if (this.stock <= this.minStockThreshold) return 'LOW_STOCK';
  return 'IN_STOCK';
});

module.exports = mongoose.model('Product', productSchema);
