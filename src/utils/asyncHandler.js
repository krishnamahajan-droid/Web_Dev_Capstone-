// Wraps async controllers so thrown errors reach the error middleware
// (saves us from writing try/catch in every controller).
module.exports = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
