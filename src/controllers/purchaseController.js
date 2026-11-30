const PurchaseOrder = require('../models/PurchaseOrder');
const purchaseService = require('../services/purchaseService');
const asyncHandler = require('../utils/asyncHandler');
const { ApiError, sendSuccess } = require('../utils/apiResponse');
const { getPagination, buildMeta, escapeRegex } = require('../utils/pagination');

exports.createPurchase = asyncHandler(async (req, res) => {
  const { supplier, items, expectedDate, notes, status } = req.body;
  const po = await purchaseService.createPO({ businessId: req.user.business, user: req.user, supplier, items, expectedDate, notes, status });
  sendSuccess(res, po, 'Purchase order created', 201);
});

exports.listPurchases = asyncHandler(async (req, res) => {
  const { status, supplier, q } = req.query;
  const { page, limit, skip } = getPagination(req.query);
  const filter = { business: req.user.business };
  if (status) filter.status = status;
  if (supplier) filter.supplier = supplier;
  if (q) filter.poNumber = new RegExp(escapeRegex(q), 'i');
  const [items, total] = await Promise.all([
    PurchaseOrder.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('supplier', 'name companyName'),
    PurchaseOrder.countDocuments(filter),
  ]);
  sendSuccess(res, items, 'OK', 200, buildMeta(page, limit, total));
});

exports.getPurchase = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findOne({ _id: req.params.id, business: req.user.business })
    .populate('supplier', 'name companyName email phone').populate('createdBy', 'name');
  if (!po) throw new ApiError(404, 'Purchase order not found');
  sendSuccess(res, po);
});

exports.updatePurchase = asyncHandler(async (req, res) => {
  const { supplier, items, expectedDate, notes } = req.body;
  sendSuccess(res, await purchaseService.updatePO({ businessId: req.user.business, poId: req.params.id, supplier, items, expectedDate, notes }), 'Purchase order updated');
});

// PATCH /api/purchases/:id/status  { status: ORDERED | CANCELLED }
exports.updateStatus = asyncHandler(async (req, res) => {
  sendSuccess(res, await purchaseService.setStatus({ businessId: req.user.business, poId: req.params.id, status: req.body.status }), 'Status updated');
});

// POST /api/purchases/:id/receive  { items?: [{ product, quantity }] }
exports.receivePurchase = asyncHandler(async (req, res) => {
  const po = await purchaseService.receiveStock({ businessId: req.user.business, poId: req.params.id, user: req.user, receipts: req.body.items });
  sendSuccess(res, po, 'Stock received');
});
