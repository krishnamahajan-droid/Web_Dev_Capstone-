// Registers listeners for internal events. Called once from app.js.
const emitter = require('./eventEmitter');
const notificationService = require('../services/notificationService');
const { emitToBusiness } = require('../config/socket');
const { ROLES } = require('../utils/constants');
const { sendMail } = require('../utils/mailer');
const Business = require('../models/Business');
const User = require('../models/User');

let registered = false;

// Wrap async listeners so a rejected promise is logged instead of crashing Node
const safe = (fn) => (payload) => {
  Promise.resolve(fn(payload)).catch((err) => console.error('Event listener failed:', err));
};

function registerEventListeners() {
  if (registered) return; // avoid duplicate listeners (e.g. in tests)
  registered = true;

  // Stock changed -> tell connected clients, then check low/out-of-stock levels
  emitter.on('stockUpdated', safe(async ({ product }) => {
    emitToBusiness(product.business, 'stock:updated', {
      productId: product._id,
      stock: product.stock,
      name: product.name,
    });
    await notificationService.evaluateStockLevel(product);
  }));

  // A low/out-of-stock alert was created -> optional email to admins/managers
  emitter.on('lowStockDetected', safe(async ({ product, level }) => {
    const business = await Business.findById(product.business).select('settings name');
    if (!business || !business.settings.notifications.email) return;
    const users = await User.find({
      business: product.business,
      isActive: true,
      role: { $in: [ROLES.ADMIN, ROLES.MANAGER] },
      'notificationPreferences.lowStock': true,
    }).select('email');
    const label = level === 'OUT' ? 'is OUT OF STOCK' : `is running low (${product.stock} left)`;
    await Promise.all(
      users.map((u) =>
        sendMail({ to: u.email, subject: `[StockFlow] ${product.name} ${label}`, text: `${product.name} (${product.sku}) ${label}.` })
      )
    );
  }));

  // New sale -> real-time notification for admins and managers
  emitter.on('saleCreated', safe(async ({ sale }) => {
    await notificationService.createNotification({
      business: sale.business,
      type: 'SALE',
      title: 'New sale recorded',
      message: `Invoice ${sale.invoiceNumber} - total ${(sale.grandTotal / 100).toFixed(2)}`,
      audience: [ROLES.ADMIN, ROLES.MANAGER],
      link: `/sales/${sale._id}`,
    });
    emitToBusiness(sale.business, 'sale:created', { id: sale._id, invoiceNumber: sale.invoiceNumber, grandTotal: sale.grandTotal }, [ROLES.ADMIN, ROLES.MANAGER]);
  }));

  emitter.on('saleCancelled', safe(async ({ sale }) => {
    emitToBusiness(sale.business, 'sale:updated', { id: sale._id, status: sale.status }, [ROLES.ADMIN, ROLES.MANAGER]);
  }));

  emitter.on('purchaseUpdated', safe(async ({ purchaseOrder }) => {
    emitToBusiness(purchaseOrder.business, 'purchase:updated', {
      id: purchaseOrder._id,
      poNumber: purchaseOrder.poNumber,
      status: purchaseOrder.status,
    }, [ROLES.ADMIN, ROLES.MANAGER]);
  }));

  emitter.on('purchaseReceived', safe(async ({ purchaseOrder }) => {
    await notificationService.createNotification({
      business: purchaseOrder.business,
      type: 'PURCHASE',
      title: 'Purchase order received',
      message: `${purchaseOrder.poNumber} is now ${purchaseOrder.status.replace('_', ' ').toLowerCase()}`,
      audience: [ROLES.ADMIN, ROLES.MANAGER],
      link: `/purchases`,
    });
  }));
}

module.exports = { registerEventListeners };
