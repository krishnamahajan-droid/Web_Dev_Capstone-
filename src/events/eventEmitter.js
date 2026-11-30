// One shared Node.js EventEmitter for internal application events.
// Services EMIT events after business actions; listeners (stockEvents.js) REACT to them.
// This keeps modules decoupled: salesService does not need to know about notifications.
//
// Events used:
//   saleCreated       { sale }
//   saleCancelled     { sale }
//   stockUpdated      { product, previousStock, movement }
//   lowStockDetected  { product, level: 'LOW' | 'OUT', notification }
//   purchaseUpdated   { purchaseOrder }
//   purchaseReceived  { purchaseOrder, received }
const { EventEmitter } = require('events');

const emitter = new EventEmitter();

// A failing listener must never crash the server
const originalEmit = emitter.emit.bind(emitter);
emitter.safeEmit = (event, payload) => {
  try {
    originalEmit(event, payload);
  } catch (err) {
    console.error(`Listener error for "${event}":`, err);
  }
};

module.exports = emitter;
