// Socket.IO with JWT authentication.
// Each business has its own "room" so users only receive their own business's events.
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const env = require('./env');
const User = require('../models/User');

let io = null;

function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: env.clientUrl, credentials: true },
  });

  // Runs before a connection is accepted. The client sends its access token
  // in socket.handshake.auth.token
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      if (!token) return next(new Error('Authentication required'));

      const payload = jwt.verify(token, env.jwt.accessSecret);
      const user = await User.findById(payload.id).select('business role isActive');
      if (!user || !user.isActive) return next(new Error('User not allowed'));

      socket.user = { id: user._id.toString(), business: user.business.toString(), role: user.role };
      next();
    } catch (err) {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    // Business room = data isolation. Role room = targeted alerts.
    socket.join(`business:${socket.user.business}`);
    socket.join(`business:${socket.user.business}:role:${socket.user.role}`);
  });

  return io;
}

// Send an event to a whole business, or only to certain roles of that business
function emitToBusiness(businessId, event, payload, roles = null) {
  if (!io) return; // socket not started (e.g. in some tests)
  const id = businessId.toString();
  if (!roles || roles.length === 0) {
    io.to(`business:${id}`).emit(event, payload);
  } else {
    roles.forEach((role) => io.to(`business:${id}:role:${role}`).emit(event, payload));
  }
}

module.exports = { initSocket, emitToBusiness };
