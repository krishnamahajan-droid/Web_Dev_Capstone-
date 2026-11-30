const Supplier = require('../models/Supplier');
const Product = require('../models/Product');
const PurchaseOrder = require('../models/PurchaseOrder');
const asyncHandler = require('../utils/asyncHandler');
const { ApiError, sendSuccess } = require('../utils/apiResponse');
const { escapeRegex } = require('../utils/pagination');

const FIELDS = ['name', 'companyName', 'email', 'phone', 'address', 'contactPerson'];

exports.listSuppliers = asyncHandler(async (req, res) => {
  const filter = { business: req.user.business };
  if (req.query.q) {
    const re = new RegExp(escapeRegex(req.query.q), 'i');
    filter.$or = [{ name: re }, { companyName: re }, { email: re }, { contactPerson: re }];
  }
  sendSuccess(res, await Supplier.find(filter).sort({ name: 1 }));
});

exports.getSupplier = asyncHandler(async (req, res) => {
  const supplier = await Supplier.findOne({ _id: req.params.id, business: req.user.business });
  if (!supplier) throw new ApiError(404, 'Supplier not found');
  const [products, purchases] = await Promise.all([
    Product.find({ business: req.user.business, supplier: supplier._id }).select('name sku stock').limit(50),
    PurchaseOrder.find({ business: req.user.business, supplier: supplier._id }).sort({ createdAt: -1 }).limit(20),
  ]);
  sendSuccess(res, { supplier, products, purchases });
});

// GET /api/suppliers/:id/purchases
exports.supplierPurchases = asyncHandler(async (req, res) => {
  const supplier = await Supplier.findOne({ _id: req.params.id, business: req.user.business });
  if (!supplier) throw new ApiError(404, 'Supplier not found');
  sendSuccess(res, await PurchaseOrder.find({ business: req.user.business, supplier: supplier._id }).sort({ createdAt: -1 }));
});

exports.createSupplier = asyncHandler(async (req, res) => {
  const data = { business: req.user.business };
  FIELDS.forEach((k) => { if (req.body[k] !== undefined) data[k] = req.body[k]; });
  sendSuccess(res, await Supplier.create(data), 'Supplier created', 201);
});

exports.updateSupplier = asyncHandler(async (req, res) => {
  const supplier = await Supplier.findOne({ _id: req.params.id, business: req.user.business });
  if (!supplier) throw new ApiError(404, 'Supplier not found');
  FIELDS.forEach((k) => { if (req.body[k] !== undefined) supplier[k] = req.body[k]; });
  await supplier.save();
  sendSuccess(res, supplier, 'Supplier updated');
});

exports.deleteSupplier = asyncHandler(async (req, res) => {
  const supplier = await Supplier.findOne({ _id: req.params.id, business: req.user.business });
  if (!supplier) throw new ApiError(404, 'Supplier not found');
  const [products, orders] = await Promise.all([
    Product.countDocuments({ business: req.user.business, supplier: supplier._id }),
    PurchaseOrder.countDocuments({ business: req.user.business, supplier: supplier._id }),
  ]);
  if (products || orders) throw new ApiError(409, 'Cannot delete: this supplier is linked to products or purchase orders');
  await supplier.deleteOne();
  sendSuccess(res, null, 'Supplier deleted');
});
