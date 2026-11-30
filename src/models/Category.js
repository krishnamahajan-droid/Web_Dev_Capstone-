const mongoose = require('mongoose');

const categorySchema = new mongoose.Schema(
  {
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true },
    name: { type: String, required: [true, 'Category name is required'], trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true }
);

// The same name may exist in different businesses, but not twice in one
categorySchema.index({ business: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('Category', categorySchema);
