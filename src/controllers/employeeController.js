const User = require('../models/User');
const Sale = require('../models/Sale');
const StockMovement = require('../models/StockMovement');
const RefreshToken = require('../models/RefreshToken');
const asyncHandler = require('../utils/asyncHandler');
const { ApiError, sendSuccess } = require('../utils/apiResponse');
const { escapeRegex } = require('../utils/pagination');

// All queries below filter by req.user.business, so admins only ever see their own staff.

exports.listEmployees = asyncHandler(async (req, res) => {
  const filter = { business: req.user.business };
  if (req.query.q) {
    const re = new RegExp(escapeRegex(req.query.q), 'i');
    filter.$or = [{ name: re }, { email: re }];
  }
  if (req.query.role) filter.role = req.query.role;
  sendSuccess(res, await User.find(filter).sort({ createdAt: 1 }));
});

// POST /api/employees  - admin creates an account and gives the person a starting password
exports.createEmployee = asyncHandler(async (req, res) => {
  const { name, email, password, role, phone } = req.body;
  if (await User.exists({ email: email.toLowerCase() })) throw new ApiError(409, 'An account with this email already exists');
  const user = await User.create({ business: req.user.business, name, email, password, role, phone });
  sendSuccess(res, user, 'Employee created', 201);
});

// PUT /api/employees/:id  - role, active flag, name, phone, optional password reset
exports.updateEmployee = asyncHandler(async (req, res) => {
  const target = await User.findOne({ _id: req.params.id, business: req.user.business });
  if (!target) throw new ApiError(404, 'Employee not found');

  const isSelf = target._id.equals(req.user._id);
  const touchesPermissions = req.body.role !== undefined || req.body.isActive !== undefined;
  // Anti-escalation rules: nobody edits their own role/status, and the owner is protected
  if (touchesPermissions && isSelf) throw new ApiError(403, 'You cannot change your own role or status');
  if (touchesPermissions && target.isOwner) throw new ApiError(403, 'The business owner cannot be modified');

  ['name', 'phone', 'role', 'isActive'].forEach((k) => {
    if (req.body[k] !== undefined) target[k] = req.body[k];
  });
  if (req.body.password) target.password = req.body.password;
  await target.save();

  // Deactivated users or password resets must lose existing sessions
  if (req.body.isActive === false || req.body.password) {
    await RefreshToken.updateMany({ user: target._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  }
  sendSuccess(res, target, 'Employee updated');
});

// GET /api/employees/:id/activity
exports.employeeActivity = asyncHandler(async (req, res) => {
  const target = await User.findOne({ _id: req.params.id, business: req.user.business });
  if (!target) throw new ApiError(404, 'Employee not found');
  const [sales, movements] = await Promise.all([
    Sale.find({ business: req.user.business, soldBy: target._id }).sort({ createdAt: -1 }).limit(10)
      .select('invoiceNumber grandTotal status createdAt'),
    StockMovement.find({ business: req.user.business, performedBy: target._id }).sort({ createdAt: -1 }).limit(10)
      .populate('product', 'name sku'),
  ]);
  sendSuccess(res, { user: target, sales, movements });
});
