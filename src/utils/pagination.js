// Reads ?page=&limit= and returns skip/limit.
function getPagination(query, defaultLimit = 10, maxLimit = 100) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || defaultLimit, 1), maxLimit);
  return { page, limit, skip: (page - 1) * limit };
}

const buildMeta = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) || 1 });

// Escape user text before using it in a RegExp (prevents regex injection)
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

module.exports = { getPagination, buildMeta, escapeRegex };
