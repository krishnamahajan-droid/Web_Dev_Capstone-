// Reports use MongoDB aggregation pipelines. Every pipeline starts with
// $match { business } so reports can never include another business's data.
const mongoose = require('mongoose');
const Sale = require('../models/Sale');
const Product = require('../models/Product');
const PurchaseOrder = require('../models/PurchaseOrder');
const StockMovement = require('../models/StockMovement');
const Supplier = require('../models/Supplier');
const asyncHandler = require('../utils/asyncHandler');
const { ApiError, sendSuccess } = require('../utils/apiResponse');
const { toCSV } = require('../utils/csv');

const TZ = 'Asia/Kolkata';
const oid = (id) => new mongoose.Types.ObjectId(id);

// ?from=YYYY-MM-DD&to=YYYY-MM-DD  ->  { $gte, $lte } for createdAt
function dateRange(q, defaultDays = null) {
  let from = q.from ? new Date(q.from) : null;
  let to = q.to ? new Date(q.to) : null;
  if (to) to.setHours(23, 59, 59, 999);
  if (!from && defaultDays) {
    from = new Date();
    from.setDate(from.getDate() - defaultDays + 1);
    from.setHours(0, 0, 0, 0);
  }
  if ((from && isNaN(from)) || (to && isNaN(to))) throw new ApiError(400, 'Invalid date range');
  const range = {};
  if (from) range.$gte = from;
  if (to) range.$lte = to;
  return Object.keys(range).length ? range : null;
}

const salesMatch = (business, q, defaultDays) => {
  const m = { business: oid(business), status: 'COMPLETED' };
  const r = dateRange(q, defaultDays);
  if (r) m.createdAt = r;
  return m;
};

// ---- Each report returns { columns, rows, summary? }. columns[].money => paise (CSV shows rupees)
const reports = {
  // Daily / weekly / monthly sales
  sales: async (business, q) => {
    const formats = { day: '%Y-%m-%d', week: '%G-W%V', month: '%Y-%m' };
    const period = formats[q.period] ? q.period : 'day';
    const rows = await Sale.aggregate([
      { $match: salesMatch(business, q, period === 'day' ? 30 : period === 'week' ? 90 : 365) },
      { $group: {
        _id: { $dateToString: { format: formats[period], date: '$createdAt', timezone: TZ } },
        revenue: { $sum: '$grandTotal' }, orders: { $sum: 1 }, itemsSold: { $sum: { $sum: '$items.quantity' } },
        tax: { $sum: '$taxAmount' }, discount: { $sum: '$discountTotal' },
      } },
      { $project: { _id: 0, period: '$_id', revenue: 1, orders: 1, itemsSold: 1, tax: 1, discount: 1 } },
      { $sort: { period: 1 } },
    ]);
    return {
      columns: [{ key: 'period', label: period.toUpperCase() }, { key: 'orders', label: 'Orders' }, { key: 'itemsSold', label: 'Items sold' },
        { key: 'discount', label: 'Discount', money: true }, { key: 'tax', label: 'Tax', money: true }, { key: 'revenue', label: 'Revenue', money: true }],
      rows,
    };
  },

  // Product-wise sales
  'product-sales': async (business, q) => {
    const rows = await Sale.aggregate([
      { $match: salesMatch(business, q) },
      { $unwind: '$items' },
      { $group: { _id: '$items.product', name: { $first: '$items.name' }, sku: { $first: '$items.sku' },
        quantity: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' } } },
      { $project: { _id: 0, product: '$_id', name: 1, sku: 1, quantity: 1, revenue: 1 } },
      { $sort: { revenue: -1 } },
    ]);
    return { columns: [{ key: 'name', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'quantity', label: 'Units sold' }, { key: 'revenue', label: 'Revenue', money: true }], rows };
  },

  // Category-wise sales
  'category-sales': async (business, q) => {
    const rows = await Sale.aggregate([
      { $match: salesMatch(business, q) },
      { $unwind: '$items' },
      { $group: { _id: '$items.category', quantity: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' } } },
      { $lookup: { from: 'categories', localField: '_id', foreignField: '_id', as: 'cat' } },
      { $project: { _id: 0, category: { $ifNull: [{ $arrayElemAt: ['$cat.name', 0] }, 'Uncategorized'] }, quantity: 1, revenue: 1 } },
      { $sort: { revenue: -1 } },
    ]);
    return { columns: [{ key: 'category', label: 'Category' }, { key: 'quantity', label: 'Units sold' }, { key: 'revenue', label: 'Revenue', money: true }], rows };
  },

  // Best-selling products (by units)
  'best-selling': async (business, q) => {
    const limit = Math.min(parseInt(q.limit, 10) || 10, 50);
    const rows = await Sale.aggregate([
      { $match: salesMatch(business, q) },
      { $unwind: '$items' },
      { $group: { _id: '$items.product', name: { $first: '$items.name' }, sku: { $first: '$items.sku' },
        quantity: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' } } },
      { $sort: { quantity: -1 } },
      { $limit: limit },
      { $project: { _id: 0, name: 1, sku: 1, quantity: 1, revenue: 1 } },
    ]);
    return { columns: [{ key: 'name', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'quantity', label: 'Units sold' }, { key: 'revenue', label: 'Revenue', money: true }], rows };
  },

  // Inventory valuation
  'inventory-valuation': async (business) => {
    const rows = await Product.aggregate([
      { $match: { business: oid(business) } },
      { $lookup: { from: 'categories', localField: 'category', foreignField: '_id', as: 'cat' } },
      { $project: {
        _id: 0, name: 1, sku: 1, stock: 1, costPrice: 1, sellingPrice: 1,
        category: { $ifNull: [{ $arrayElemAt: ['$cat.name', 0] }, 'Uncategorized'] },
        costValue: { $multiply: ['$stock', '$costPrice'] },
        retailValue: { $multiply: ['$stock', '$sellingPrice'] },
      } },
      { $sort: { costValue: -1 } },
    ]);
    const summary = rows.reduce((s, r) => ({ units: s.units + r.stock, costValue: s.costValue + r.costValue, retailValue: s.retailValue + r.retailValue }), { units: 0, costValue: 0, retailValue: 0 });
    return {
      columns: [{ key: 'name', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'category', label: 'Category' }, { key: 'stock', label: 'Stock' },
        { key: 'costPrice', label: 'Cost price', money: true }, { key: 'costValue', label: 'Value at cost', money: true },
        { key: 'sellingPrice', label: 'Selling price', money: true }, { key: 'retailValue', label: 'Value at retail', money: true }],
      rows, summary,
    };
  },

  'low-stock': async (business) => {
    const rows = await Product.aggregate([
      { $match: { business: oid(business), $expr: { $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', '$minStockThreshold'] }] } } },
      { $project: { _id: 0, name: 1, sku: 1, stock: 1, minStockThreshold: 1, shortBy: { $subtract: ['$minStockThreshold', '$stock'] } } },
      { $sort: { stock: 1 } },
    ]);
    return { columns: [{ key: 'name', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'stock', label: 'Stock' }, { key: 'minStockThreshold', label: 'Minimum' }], rows };
  },

  'out-of-stock': async (business) => {
    const rows = await Product.aggregate([
      { $match: { business: oid(business), stock: { $lte: 0 } } },
      { $project: { _id: 0, name: 1, sku: 1, minStockThreshold: 1 } },
      { $sort: { name: 1 } },
    ]);
    return { columns: [{ key: 'name', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'minStockThreshold', label: 'Minimum' }], rows };
  },

  // Purchase history grouped by supplier (excluding cancelled orders)
  'supplier-purchases': async (business, q) => {
    const match = { business: oid(business), status: { $ne: 'CANCELLED' } };
    const r = dateRange(q);
    if (r) match.createdAt = r;
    if (q.supplier) match.supplier = oid(q.supplier);
    const rows = await PurchaseOrder.aggregate([
      { $match: match },
      { $group: { _id: '$supplier', orders: { $sum: 1 }, totalAmount: { $sum: '$totalAmount' }, lastOrder: { $max: '$createdAt' } } },
      { $lookup: { from: 'suppliers', localField: '_id', foreignField: '_id', as: 's' } },
      { $project: { _id: 0, supplier: { $ifNull: [{ $arrayElemAt: ['$s.name', 0] }, 'Unknown'] }, orders: 1, totalAmount: 1, lastOrder: 1 } },
      { $sort: { totalAmount: -1 } },
    ]);
    return { columns: [{ key: 'supplier', label: 'Supplier' }, { key: 'orders', label: 'Orders' }, { key: 'totalAmount', label: 'Total ordered', money: true }, { key: 'lastOrder', label: 'Last order' }], rows };
  },

  // Stock movement history
  'stock-movements': async (business, q) => {
    const match = { business: oid(business) };
    const r = dateRange(q);
    if (r) match.createdAt = r;
    if (q.type) match.type = q.type;
    const rows = await StockMovement.aggregate([
      { $match: match },
      { $sort: { createdAt: -1 } },
      { $limit: 5000 },
      { $lookup: { from: 'products', localField: 'product', foreignField: '_id', as: 'p' } },
      { $lookup: { from: 'users', localField: 'performedBy', foreignField: '_id', as: 'u' } },
      { $project: {
        _id: 0, date: '$createdAt', type: 1, change: 1, balanceAfter: 1, reference: 1, reason: 1,
        product: { $arrayElemAt: ['$p.name', 0] }, sku: { $arrayElemAt: ['$p.sku', 0] }, by: { $arrayElemAt: ['$u.name', 0] },
      } },
    ]);
    return { columns: [{ key: 'date', label: 'Date' }, { key: 'product', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'type', label: 'Type' },
      { key: 'change', label: 'Change' }, { key: 'balanceAfter', label: 'Balance' }, { key: 'reference', label: 'Reference' }, { key: 'reason', label: 'Reason' }, { key: 'by', label: 'By' }], rows };
  },
};

// GET /api/reports/:name?from=&to=&period=&format=csv
exports.getReport = asyncHandler(async (req, res) => {
  const fn = reports[req.params.name];
  if (!fn) throw new ApiError(404, `Unknown report. Available: ${Object.keys(reports).join(', ')}`);
  const result = await fn(req.user.business, req.query);

  if (req.query.format === 'csv') {
    const rows = result.rows.map((row) => {
      const copy = { ...row };
      result.columns.filter((c) => c.money).forEach((c) => { if (typeof copy[c.key] === 'number') copy[c.key] = (copy[c.key] / 100).toFixed(2); });
      return copy;
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.name}-${new Date().toISOString().slice(0, 10)}.csv"`);
    return res.send(toCSV(rows, result.columns));
  }
  sendSuccess(res, result);
});

// GET /api/reports/dashboard?from=&to=   (defaults to the last 30 days)
exports.dashboard = asyncHandler(async (req, res) => {
  const business = oid(req.user.business);
  const range = dateRange(req.query, 30);
  const saleMatch = { business, status: 'COMPLETED', createdAt: range };

  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
  sixMonthsAgo.setDate(1);
  sixMonthsAgo.setHours(0, 0, 0, 0);

  const [productStats, salesStats, suppliers, recentSales, recentMovements, salesOverview, categoryDistribution, monthlySales, monthlyPurchases] = await Promise.all([
    Product.aggregate([
      { $match: { business } },
      { $group: {
        _id: null, totalProducts: { $sum: 1 }, totalQuantity: { $sum: '$stock' },
        inventoryValue: { $sum: { $multiply: ['$stock', '$costPrice'] } },
        outOfStock: { $sum: { $cond: [{ $lte: ['$stock', 0] }, 1, 0] } },
        lowStock: { $sum: { $cond: [{ $and: [{ $gt: ['$stock', 0] }, { $lte: ['$stock', '$minStockThreshold'] }] }, 1, 0] } },
      } },
    ]),
    Sale.aggregate([{ $match: saleMatch }, { $group: { _id: null, totalSales: { $sum: '$grandTotal' }, orders: { $sum: 1 } } }]),
    Supplier.countDocuments({ business }),
    Sale.find({ business }).sort({ createdAt: -1 }).limit(6).populate('soldBy', 'name').select('invoiceNumber grandTotal status createdAt soldBy paymentMethod'),
    StockMovement.find({ business }).sort({ createdAt: -1 }).limit(8).populate('product', 'name sku').select('type change balanceAfter createdAt product'),
    Sale.aggregate([
      { $match: saleMatch },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, revenue: { $sum: '$grandTotal' }, orders: { $sum: 1 } } },
      { $project: { _id: 0, date: '$_id', revenue: 1, orders: 1 } },
      { $sort: { date: 1 } },
    ]),
    Product.aggregate([
      { $match: { business } },
      { $group: { _id: '$category', quantity: { $sum: '$stock' }, value: { $sum: { $multiply: ['$stock', '$costPrice'] } } } },
      { $lookup: { from: 'categories', localField: '_id', foreignField: '_id', as: 'c' } },
      { $project: { _id: 0, name: { $ifNull: [{ $arrayElemAt: ['$c.name', 0] }, 'Uncategorized'] }, quantity: 1, value: 1 } },
      { $sort: { value: -1 } },
    ]),
    Sale.aggregate([
      { $match: { business, status: 'COMPLETED', createdAt: { $gte: sixMonthsAgo } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: TZ } }, sales: { $sum: '$grandTotal' } } },
    ]),
    StockMovement.aggregate([
      { $match: { business, type: 'PURCHASE', createdAt: { $gte: sixMonthsAgo } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: TZ } }, purchases: { $sum: { $multiply: ['$change', '$unitCost'] } } } },
    ]),
  ]);

  // Merge sales and purchases per month for the "monthly performance" chart
  const months = {};
  monthlySales.forEach((m) => { months[m._id] = { month: m._id, sales: m.sales, purchases: 0 }; });
  monthlyPurchases.forEach((m) => { months[m._id] = { ...(months[m._id] || { month: m._id, sales: 0 }), purchases: m.purchases }; });

  const p = productStats[0] || { totalProducts: 0, totalQuantity: 0, inventoryValue: 0, outOfStock: 0, lowStock: 0 };
  const s = salesStats[0] || { totalSales: 0, orders: 0 };
  sendSuccess(res, {
    stats: { ...p, _id: undefined, totalSales: s.totalSales, orders: s.orders, totalSuppliers: suppliers },
    range: { from: range.$gte, to: range.$lte || new Date() },
    recentSales, recentMovements, salesOverview, categoryDistribution,
    monthlyPerformance: Object.values(months).sort((a, b) => a.month.localeCompare(b.month)),
  });
});
