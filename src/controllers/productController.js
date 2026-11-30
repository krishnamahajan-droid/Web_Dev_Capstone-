const Product = require('../models/Product');
const Category = require('../models/Category');
const Supplier = require('../models/Supplier');
const Sale = require('../models/Sale');
const PurchaseOrder = require('../models/PurchaseOrder');
const StockMovement = require('../models/StockMovement');
const Notification = require('../models/Notification');
const stockService = require('../services/stockService');
const asyncHandler = require('../utils/asyncHandler');
const { ApiError, sendSuccess } = require('../utils/apiResponse');
const { getPagination, buildMeta, escapeRegex } = require('../utils/pagination');

const EDITABLE = ['name', 'sku', 'barcode', 'description', 'category', 'supplier', 'sellingPrice', 'costPrice', 'minStockThreshold', 'unit', 'imageUrl'];
const SORTS = { name: 'name', sku: 'sku', price: 'sellingPrice', stock: 'stock', created: 'createdAt' };

// Category and supplier must belong to the SAME business (blocks cross-business linking)
async function checkRelations(businessId, { category, supplier }) {
  if (category && !(await Category.exists({ _id: category, business: businessId }))) throw new ApiError(400, 'Category not found');
  if (supplier && !(await Supplier.exists({ _id: supplier, business: businessId }))) throw new ApiError(400, 'Supplier not found');
}

// GET /api/products?q=&category=&supplier=&status=in|low|out&sort=&order=&page=&limit=
exports.listProducts = asyncHandler(async (req, res) => {
  const { q, category, supplier, status, sort = 'created', order = 'desc' } = req.query;
  const { page, limit, skip } = getPagination(req.query);
  const filter = { business: req.user.business };

  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: re }, { sku: re }, { barcode: re }];
  }
  if (category) filter.category = category === 'none' ? null : category;
  if (supplier) filter.supplier = supplier;
  if (status === 'out') filter.stock = { $lte: 0 };
  if (status === 'low') filter.$expr = { $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', '$minStockThreshold'] }] };
  if (status === 'in') filter.$expr = { $gt: ['$stock', '$minStockThreshold'] };

  const sortField = SORTS[sort] || 'createdAt';
  const [items, total] = await Promise.all([
    Product.find(filter).populate('category', 'name').populate('supplier', 'name')
      .sort({ [sortField]: order === 'asc' ? 1 : -1, _id: 1 }).skip(skip).limit(limit),
    Product.countDocuments(filter),
  ]);
  sendSuccess(res, items, 'OK', 200, buildMeta(page, limit, total));
});

// GET /api/products/:id  (includes the latest stock movements)
exports.getProduct = asyncHandler(async (req, res) => {
  const product = await Product.findOne({ _id: req.params.id, business: req.user.business })
    .populate('category', 'name').populate('supplier', 'name companyName');
  if (!product) throw new ApiError(404, 'Product not found');
  const movements = await StockMovement.find({ business: req.user.business, product: product._id })
    .sort({ createdAt: -1 }).limit(15).populate('performedBy', 'name');
  sendSuccess(res, { product, movements });
});

// POST /api/products  (initialStock creates an opening-stock movement in the ledger)
exports.createProduct = asyncHandler(async (req, res) => {
  const data = { business: req.user.business };
  EDITABLE.forEach((k) => { if (req.body[k] !== undefined && req.body[k] !== '') data[k] = req.body[k]; });
  await checkRelations(req.user.business, data);

  const product = await Product.create({ ...data, stock: 0 });
  const initial = Number(req.body.initialStock || 0);
  if (initial > 0) {
    const r = await stockService.applyMovement({
      business: req.user.business, productId: product._id, change: initial, type: 'MANUAL_ADJUSTMENT',
      userId: req.user._id, reason: 'Opening stock', unitCost: product.costPrice,
    });
    stockService.publishStockUpdates([r]);
    return sendSuccess(res, r.product, 'Product created', 201);
  }
  sendSuccess(res, product, 'Product created', 201);
});

// PUT /api/products/:id  (stock is NOT editable here; use /api/stock)
exports.updateProduct = asyncHandler(async (req, res) => {
  const product = await Product.findOne({ _id: req.params.id, business: req.user.business });
  if (!product) throw new ApiError(404, 'Product not found');
  await checkRelations(req.user.business, req.body);

  EDITABLE.forEach((k) => {
    if (req.body[k] === undefined) return;
    product[k] = req.body[k] === '' ? undefined : req.body[k];
  });
  await product.save();

  // A new threshold may change the alert state
  const emitter = require('../events/eventEmitter');
  emitter.safeEmit('stockUpdated', { product, previousStock: product.stock });
  sendSuccess(res, product, 'Product updated');
});

// DELETE /api/products/:id  (blocked when the product appears in sales/purchase orders)
exports.deleteProduct = asyncHandler(async (req, res) => {
  const product = await Product.findOne({ _id: req.params.id, business: req.user.business });
  if (!product) throw new ApiError(404, 'Product not found');

  const [inSales, inPOs] = await Promise.all([
    Sale.exists({ business: req.user.business, 'items.product': product._id }),
    PurchaseOrder.exists({ business: req.user.business, 'items.product': product._id }),
  ]);
  if (inSales || inPOs) throw new ApiError(409, 'This product is used in sales or purchase orders and cannot be deleted');

  await Promise.all([
    StockMovement.deleteMany({ business: req.user.business, product: product._id }),
    Notification.deleteMany({ business: req.user.business, product: product._id }),
    product.deleteOne(),
  ]);
  sendSuccess(res, null, 'Product deleted');
});
