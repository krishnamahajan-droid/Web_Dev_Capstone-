const crypto = require('crypto');
const Business = require('../models/Business');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const env = require('../config/env');
const asyncHandler = require('../utils/asyncHandler');
const { ApiError, sendSuccess } = require('../utils/apiResponse');
const { signAccessToken, generateRefreshToken, hashToken, parseDuration } = require('../utils/generateToken');
const { sendMail } = require('../utils/mailer');

const COOKIE_NAME = 'refreshToken';
const cookieOptions = () => ({
  httpOnly: true, // JavaScript in the browser cannot read it (protects against XSS theft)
  secure: env.isProd,
  sameSite: env.isProd ? 'none' : 'lax',
  path: '/api/auth', // cookie is only sent to auth endpoints
  maxAge: parseDuration(env.jwt.refreshExpiresIn),
});

// Creates a refresh-token record + cookie and returns a fresh access token
async function startSession(req, res, user, family = crypto.randomUUID()) {
  const refreshToken = generateRefreshToken();
  await RefreshToken.create({
    user: user._id,
    business: user.business,
    tokenHash: hashToken(refreshToken),
    family,
    expiresAt: new Date(Date.now() + parseDuration(env.jwt.refreshExpiresIn)),
    userAgent: req.headers['user-agent'],
    ip: req.ip,
  });
  res.cookie(COOKIE_NAME, refreshToken, cookieOptions());
  return signAccessToken(user);
}

// POST /api/auth/register  -> creates the Business AND its first ADMIN together
exports.register = asyncHandler(async (req, res) => {
  const { businessName, name, email, password, phone } = req.body;
  if (await User.exists({ email: email.toLowerCase() })) throw new ApiError(409, 'An account with this email already exists');

  const business = await Business.create({ name: businessName, email, phone });
  let user;
  try {
    user = await User.create({ business: business._id, name, email, password, phone, role: 'ADMIN', isOwner: true });
  } catch (err) {
    await Business.deleteOne({ _id: business._id }); // do not leave an orphan business behind
    throw err;
  }
  business.owner = user._id;
  await business.save();

  const accessToken = await startSession(req, res, user);
  sendSuccess(res, { user, business, accessToken }, 'Registration successful', 201);
});

// POST /api/auth/login
exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
  // Same message for unknown email and wrong password (prevents account probing)
  if (!user || !(await user.comparePassword(password))) throw new ApiError(401, 'Invalid email or password');
  if (!user.isActive) throw new ApiError(403, 'Your account has been deactivated. Contact your administrator.');

  user.lastLoginAt = new Date();
  await user.save();
  const business = await Business.findById(user.business);
  const accessToken = await startSession(req, res, user);
  sendSuccess(res, { user, business, accessToken }, 'Login successful');
});

// POST /api/auth/refresh  -> rotates the refresh token
exports.refresh = asyncHandler(async (req, res) => {
  const token = req.cookies && req.cookies[COOKIE_NAME];
  if (!token) throw new ApiError(401, 'No refresh token');

  const hash = hashToken(token);
  // Atomic "claim": only one request can revoke a still-valid token
  const claimed = await RefreshToken.findOneAndUpdate(
    { tokenHash: hash, revokedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { revokedAt: new Date() } },
    { new: true }
  );

  if (!claimed) {
    const old = await RefreshToken.findOne({ tokenHash: hash });
    // A revoked token used again (outside a short grace window) = likely theft: kill the family
    if (old && old.revokedAt && Date.now() - old.revokedAt.getTime() > 10000) {
      await RefreshToken.updateMany({ family: old.family, revokedAt: null }, { $set: { revokedAt: new Date() } });
    }
    res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
    throw new ApiError(401, 'Session expired. Please log in again.');
  }

  const user = await User.findById(claimed.user);
  if (!user || !user.isActive) throw new ApiError(401, 'Account not found or deactivated');

  const accessToken = await startSession(req, res, user, claimed.family);
  sendSuccess(res, { accessToken, user }, 'Token refreshed');
});

// POST /api/auth/logout
exports.logout = asyncHandler(async (req, res) => {
  const token = req.cookies && req.cookies[COOKIE_NAME];
  if (token) await RefreshToken.updateOne({ tokenHash: hashToken(token), revokedAt: null }, { $set: { revokedAt: new Date() } });
  res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
  sendSuccess(res, null, 'Logged out');
});

// GET /api/auth/me
exports.me = asyncHandler(async (req, res) => {
  const business = await Business.findById(req.user.business);
  sendSuccess(res, { user: req.user, business });
});

// PUT /api/auth/profile  (name, phone, notification preferences only; never role)
exports.updateProfile = asyncHandler(async (req, res) => {
  const { name, phone, notificationPreferences } = req.body;
  if (name !== undefined) req.user.name = name;
  if (phone !== undefined) req.user.phone = phone;
  if (notificationPreferences) {
    ['lowStock', 'sales'].forEach((k) => {
      if (typeof notificationPreferences[k] === 'boolean') req.user.notificationPreferences[k] = notificationPreferences[k];
    });
  }
  await req.user.save();
  sendSuccess(res, req.user, 'Profile updated');
});

// PUT /api/auth/change-password  -> also logs out every other device
exports.changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.comparePassword(currentPassword))) throw new ApiError(400, 'Current password is incorrect');
  user.password = newPassword;
  await user.save();
  await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  const accessToken = await startSession(req, res, user);
  sendSuccess(res, { accessToken }, 'Password changed');
});

// POST /api/auth/forgot-password  (always answers 200: does not reveal which emails exist)
exports.forgotPassword = asyncHandler(async (req, res) => {
  const user = await User.findOne({ email: req.body.email.toLowerCase(), isActive: true });
  if (user) {
    const token = crypto.randomBytes(32).toString('hex');
    user.passwordResetToken = hashToken(token);
    user.passwordResetExpires = new Date(Date.now() + 30 * 60 * 1000);
    await user.save({ validateBeforeSave: false });
    const link = `${env.clientUrl}/reset-password/${token}`;
    await sendMail({ to: user.email, subject: 'Reset your StockFlow password', text: `Open this link within 30 minutes to reset your password:\n${link}` });
  }
  sendSuccess(res, null, 'If that email is registered, a reset link has been sent');
});

// POST /api/auth/reset-password/:token
exports.resetPassword = asyncHandler(async (req, res) => {
  const user = await User.findOne({
    passwordResetToken: hashToken(req.params.token),
    passwordResetExpires: { $gt: new Date() },
  }).select('+passwordResetToken +passwordResetExpires');
  if (!user) throw new ApiError(400, 'Reset link is invalid or has expired');

  user.password = req.body.password;
  user.passwordResetToken = undefined;
  user.passwordResetExpires = undefined;
  await user.save();
  await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  sendSuccess(res, null, 'Password reset successful. You can now log in.');
});
