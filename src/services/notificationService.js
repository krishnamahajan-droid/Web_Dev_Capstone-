const Notification = require('../models/Notification');
const emitter = require('../events/eventEmitter');
const { emitToBusiness } = require('../config/socket');
const { ALL_ROLES, ROLES } = require('../utils/constants');

// Saves a notification and pushes it in real time to the allowed roles
async function createNotification({ business, type, title, message, product, audience = ALL_ROLES, link }) {
  const notification = await Notification.create({ business, type, title, message, product, audience, link });
  emitToBusiness(business, 'notification:new', notification, audience);
  return notification;
}

// Creates an alert ONLY if there is no active alert of that type for the product
async function ensureAlert(product, type) {
  const exists = await Notification.exists({ business: product.business, type, product: product._id, active: true });
  if (exists) return null;

  const isOut = type === 'OUT_OF_STOCK';
  return createNotification({
    business: product.business,
    type,
    product: product._id,
    title: isOut ? 'Out of stock' : 'Low stock',
    message: isOut
      ? `${product.name} (${product.sku}) is out of stock.`
      : `${product.name} (${product.sku}) is low: ${product.stock} left (minimum ${product.minStockThreshold}).`,
    audience: ALL_ROLES,
    link: `/products/${product._id}`,
  });
}

async function resolveAlerts(product, types) {
  await Notification.updateMany(
    { business: product.business, product: product._id, type: { $in: types }, active: true },
    { $set: { active: false } }
  );
}

// Called after every stock change
async function evaluateStockLevel(product) {
  if (product.stock <= 0) {
    await resolveAlerts(product, ['LOW_STOCK']);
    const n = await ensureAlert(product, 'OUT_OF_STOCK');
    if (n) emitter.safeEmit('lowStockDetected', { product, level: 'OUT', notification: n });
  } else if (product.stock <= product.minStockThreshold) {
    await resolveAlerts(product, ['OUT_OF_STOCK']);
    const n = await ensureAlert(product, 'LOW_STOCK');
    if (n) emitter.safeEmit('lowStockDetected', { product, level: 'LOW', notification: n });
  } else {
    // Stock recovered: close old alerts so a future drop can alert again
    await resolveAlerts(product, ['LOW_STOCK', 'OUT_OF_STOCK']);
  }
}

module.exports = { createNotification, evaluateStockLevel };
