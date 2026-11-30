const mongoose = require('mongoose');
const Category = require('../models/Category');
const Product = require('../models/Product');
const asyncHandler = require('../utils/asyncHandler');
const { ApiError, sendSuccess } = require('../utils/apiResponse');
const { escapeRegex } = require('../utils/pagination');

// GET /api/categories?q=   (each category includes productCount)
exports.listCategories = asyncHandler(async (req, res) => {
  const match = { business: new mongoose.Types.ObjectId(req.user.business) };
  if (req.query.q) match.name = new RegExp(escapeRegex(req.query.q), 'i');

  const rows = await Category.aggregate([
    { $match: match },
    { $lookup: { from: 'products', localField: '_id', foreignField: 'category', as: 'products' } },
    { $addFields: { productCount: { $size: '$products' } } },
    { $project: { products: 0, __v: 0 } },
    { $sort: { name: 1 } },
  ]);
  sendSuccess(res, rows);
});

// GET /api/categories/:id  -> category + its products
exports.getCategory = asyncHandler(async (req, res) => {
  const category = await Category.findOne({ _id: req.params.id, business: req.user.business });
  if (!category) throw new ApiError(404, 'Category not found');
  const products = await Product.find({ business: req.user.business, category: category._id }).sort({ name: 1 });
  sendSuccess(res, { category, products });
});

exports.createCategory = asyncHandler(async (req, res) => {
  const { name, description } = req.body;
  sendSuccess(res, await Category.create({ business: req.user.business, name, description }), 'Category created', 201);
});

exports.updateCategory = asyncHandler(async (req, res) => {
  const category = await Category.findOne({ _id: req.params.id, business: req.user.business });
  if (!category) throw new ApiError(404, 'Category not found');
  if (req.body.name !== undefined) category.name = req.body.name;
  if (req.body.description !== undefined) category.description = req.body.description;
  await category.save();
  sendSuccess(res, category, 'Category updated');
});

// Unsafe deletion (category still used by products) is refused
exports.deleteCategory = asyncHandler(async (req, res) => {
  const category = await Category.findOne({ _id: req.params.id, business: req.user.business });
  if (!category) throw new ApiError(404, 'Category not found');
  const count = await Product.countDocuments({ business: req.user.business, category: category._id });
  if (count > 0) throw new ApiError(409, `Cannot delete: ${count} product(s) still use this category`);
  await category.deleteOne();
  sendSuccess(res, null, 'Category deleted');
});
