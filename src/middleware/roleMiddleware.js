const { ApiError } = require('../utils/apiResponse');

// Usage: router.post('/', protect, authorize('ADMIN', 'INVENTORY_MANAGER'), handler)
// Real permission enforcement happens HERE on the server, not by hiding buttons.
const authorize = (...allowedRoles) => (req, res, next) => {
  if (!req.user || !allowedRoles.includes(req.user.role)) {
    return next(new ApiError(403, 'You do not have permission to perform this action'));
  }
  next();
};

module.exports = { authorize };
