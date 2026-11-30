const StockMovement = require('../models/StockMovement');
const Supplier = require('../models/Supplier');
const stockService = require('../services/stockService');
const asyncHandler = require('../utils/asyncHandler');
const { ApiError, sendSuccess } = require('../utils/apiResponse');
const { getPagination, buildMeta } = require('../utils/pagination');

const IN_TYPES = ['PURCHASE', 'RETURN', 'MANUAL_ADJUSTMENT'];
const OUT_TYPES = ['MANUAL_ADJUSTMENT', 'DAMAGE', 'TRANSFER', 'RETURN'];

// POST /api/stock/in
exports.stockIn = asyncHandler(async (req, res) => {
  const { product, quantity, supplier, unitCost = 0, reference, notes, type = 'PURCHASE' } = req.body;
  if (!IN_TYPES.includes(type)) throw new ApiError(400, `Type must be one of ${IN_TYPES.join(', ')}`);
  if (supplier && !(await Supplier.exists({ _id: supplier, business: req.user.business }))) throw new ApiError(400, 'Supplier not found');

  const r = await stockService.applyMovement({
    business: req.user.business, productId: product, change: Number(quantity), type,
    userId: req.user._id, unitCost: Math.round(Number(unitCost)), supplier, reference, notes,
  });
  stockService.publishStockUpdates([r]);
  sendSuccess(res, { product: r.product, movement: r.movement }, 'Stock added', 201);
});

// POST /api/stock/out
exports.stockOut = asyncHandler(async (req, res) => {
  const { product, quantity, type = 'MANUAL_ADJUSTMENT', reason, reference, notes } = req.body;
  if (!OUT_TYPES.includes(type)) throw new ApiError(400, `Type must be one of ${OUT_TYPES.join(', ')}`);

  const r = await stockService.applyMovement({
    business: req.user.business, productId: product, change: -Number(quantity), type,
    userId: req.user._id, reason, reference, notes,
  });
  stockService.publishStockUpdates([r]);
  sendSuccess(res, { product: r.product, movement: r.movement }, 'Stock removed', 201);
});

// GET /api/stock/movements?product=&type=&from=&to=&page=&limit=
exports.listMovements = asyncHandler(async (req, res) => {
  const { product, type, from, to } = req.query;
  const { page, limit, skip } = getPagination(req.query, 15);
  const filter = { business: req.user.business };
  if (product) filter.product = product;
  if (type) filter.type = type;
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) { const d = new Date(to); d.setHours(23, 59, 59, 999); filter.createdAt.$lte = d; }
  }
  const [items, total] = await Promise.all([
    StockMovement.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate('product', 'name sku unit').populate('supplier', 'name').populate('performedBy', 'name'),
    StockMovement.countDocuments(filter),
  ]);
  sendSuccess(res, items, 'OK', 200, buildMeta(page, limit, total));
});
