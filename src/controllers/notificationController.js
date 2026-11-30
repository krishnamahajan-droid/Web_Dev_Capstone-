const Notification = require('../models/Notification');
const asyncHandler = require('../utils/asyncHandler');
const { ApiError, sendSuccess } = require('../utils/apiResponse');
const { getPagination, buildMeta } = require('../utils/pagination');

// What this user is allowed to see: their business + their role + their preferences
function visibleFilter(user) {
  const filter = { business: user.business, audience: user.role };
  const hidden = [];
  if (user.notificationPreferences && user.notificationPreferences.lowStock === false) hidden.push('LOW_STOCK', 'OUT_OF_STOCK');
  if (user.notificationPreferences && user.notificationPreferences.sales === false) hidden.push('SALE');
  if (hidden.length) filter.type = { $nin: hidden };
  return filter;
}

const present = (n, userId) => {
  const obj = n.toObject();
  obj.isRead = n.readBy.some((id) => id.equals(userId));
  delete obj.readBy;
  return obj;
};

// GET /api/notifications?unread=true&type=&page=&limit=
exports.listNotifications = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query, 20);
  const filter = visibleFilter(req.user);
  if (req.query.type) filter.type = req.query.type;
  if (req.query.unread === 'true') filter.readBy = { $ne: req.user._id };

  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ ...visibleFilter(req.user), readBy: { $ne: req.user._id } }),
  ]);
  sendSuccess(res, items.map((n) => present(n, req.user._id)), 'OK', 200, { ...buildMeta(page, limit, total), unreadCount });
});

// PATCH /api/notifications/:id/read
exports.markRead = asyncHandler(async (req, res) => {
  const n = await Notification.findOneAndUpdate(
    { ...visibleFilter(req.user), _id: req.params.id },
    { $addToSet: { readBy: req.user._id } },
    { new: true }
  );
  if (!n) throw new ApiError(404, 'Notification not found');
  sendSuccess(res, present(n, req.user._id), 'Marked as read');
});

// PATCH /api/notifications/read-all
exports.markAllRead = asyncHandler(async (req, res) => {
  await Notification.updateMany({ ...visibleFilter(req.user), readBy: { $ne: req.user._id } }, { $addToSet: { readBy: req.user._id } });
  sendSuccess(res, null, 'All notifications marked as read');
});
