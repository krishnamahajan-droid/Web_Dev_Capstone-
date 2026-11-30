const jwt = require('jsonwebtoken');
const crypto = require('crypto'); // core Node module
const env = require('../config/env');

// Short-lived access token, sent in the Authorization header
function signAccessToken(user) {
  return jwt.sign({ id: user._id, business: user.business, role: user.role }, env.jwt.accessSecret, {
    expiresIn: env.jwt.accessExpiresIn,
  });
}

// Refresh token = random string (not a JWT). Only its SHA-256 hash is stored in the DB,
// so a database leak does not expose usable tokens.
function generateRefreshToken() {
  return crypto.randomBytes(40).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// "7d" / "15m" / "1h" -> milliseconds
function parseDuration(str) {
  const match = /^(\d+)([smhd])$/.exec(str);
  if (!match) return 7 * 24 * 60 * 60 * 1000;
  const units = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return Number(match[1]) * units[match[2]];
}

module.exports = { signAccessToken, generateRefreshToken, hashToken, parseDuration };
