const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const { ApiError } = require('../utils/apiResponse');
const asyncHandler = require('../utils/asyncHandler');

// protect: requires a valid access token and attaches req.user.
// req.user.business is the ONLY businessId we trust (data isolation).
const protect = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) throw new ApiError(401, 'Not authenticated');

  let payload;
  try {
    payload = jwt.verify(header.split(' ')[1], env.jwt.accessSecret);
  } catch (err) {
    // The frontend uses this code to know it should call /auth/refresh
    const code = err.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID';
    throw new ApiError(401, 'Invalid or expired token', { code });
  }

  const user = await User.findById(payload.id);
  if (!user || !user.isActive) throw new ApiError(401, 'Account not found or deactivated');

  req.user = user;
  next();
});

module.exports = { protect };
