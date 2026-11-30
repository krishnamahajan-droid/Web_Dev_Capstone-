const Sale = require('../models/Sale');
const salesService = require('../services/salesService');
const asyncHandler = require('../utils/asyncHandler');
const { ApiError, sendSuccess } = require('../utils/apiResponse');
const { getPagination, buildMeta, escapeRegex } = require('../utils/pagination');

// Sales staff may only ever see THEIR OWN sales; admin/manager see the whole business.
const scopeFilter = (req) => {
  const filter = { business: req.user.business };
  if (req.user.role === 'SALES_STAFF') filter.soldBy = req.user._id;
  return filter;
};

// POST /api/sales
exports.createSale = asyncHandler(async (req, res) => {
  const { items, discountPercent, discountAmount, taxPercent, paymentMethod, customer, notes } = req.body;
  const sale = await salesService.createSale({
    businessId: req.user.business, user: req.user, items, discountPercent, discountAmount, taxPercent, paymentMethod, customer, notes,
  });
  sendSuccess(res, sale, 'Sale completed', 201);
});

// GET /api/sales?q=&status=&payment=&from=&to=&page=&limit=
exports.listSales = asyncHandler(async (req, res) => {
  const { q, status, payment, from, to, soldBy } = req.query;
  const { page, limit, skip } = getPagination(req.query);
  const filter = scopeFilter(req);
  if (q) filter.$or = [{ invoiceNumber: new RegExp(escapeRegex(q), 'i') }, { 'customer.name': new RegExp(escapeRegex(q), 'i') }];
  if (status) filter.status = status;
  if (payment) filter.paymentMethod = payment;
  if (soldBy && req.user.role !== 'SALES_STAFF') filter.soldBy = soldBy;
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) { const d = new Date(to); d.setHours(23, 59, 59, 999); filter.createdAt.$lte = d; }
  }
  const [items, total] = await Promise.all([
    Sale.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('soldBy', 'name'),
    Sale.countDocuments(filter),
  ]);
  sendSuccess(res, items, 'OK', 200, buildMeta(page, limit, total));
});

// GET /api/sales/:id  (also used for the printable invoice)
exports.getSale = asyncHandler(async (req, res) => {
  const sale = await Sale.findOne({ ...scopeFilter(req), _id: req.params.id }).populate('soldBy', 'name email');
  if (!sale) throw new ApiError(404, 'Sale not found');
  const Business = require('../models/Business');
  const business = await Business.findById(req.user.business).select('name email phone address currencySymbol');
  sendSuccess(res, { sale, business });
});

// POST /api/sales/:id/cancel  { status: CANCELLED | REFUNDED, reason }
exports.cancelSale = asyncHandler(async (req, res) => {
  const sale = await salesService.cancelSale({
    businessId: req.user.business, saleId: req.params.id, user: req.user, status: req.body.status, reason: req.body.reason,
  });
  sendSuccess(res, sale, `Sale ${sale.status.toLowerCase()} and stock restored`);
});
