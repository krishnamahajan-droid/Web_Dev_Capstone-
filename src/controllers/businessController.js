const Business = require('../models/Business');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');

// GET /api/business
exports.getBusiness = asyncHandler(async (req, res) => {
  sendSuccess(res, await Business.findById(req.user.business));
});

// PUT /api/business  (ADMIN) - profile, currency and inventory/notification settings
exports.updateBusiness = asyncHandler(async (req, res) => {
  const business = await Business.findById(req.user.business);
  ['name', 'email', 'phone', 'address', 'currency', 'currencySymbol'].forEach((k) => {
    if (req.body[k] !== undefined) business[k] = req.body[k];
  });
  const s = req.body.settings || {};
  if (s.defaultLowStockThreshold !== undefined) business.settings.defaultLowStockThreshold = s.defaultLowStockThreshold;
  if (s.taxRatePercent !== undefined) business.settings.taxRatePercent = s.taxRatePercent;
  if (s.invoicePrefix !== undefined) business.settings.invoicePrefix = s.invoicePrefix;
  if (s.notifications) {
    ['inApp', 'email'].forEach((k) => {
      if (typeof s.notifications[k] === 'boolean') business.settings.notifications[k] = s.notifications[k];
    });
  }
  await business.save();
  sendSuccess(res, business, 'Business updated');
});
