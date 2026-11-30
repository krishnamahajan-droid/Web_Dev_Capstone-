const { validationResult } = require('express-validator');
const { ApiError } = require('../utils/apiResponse');

// Put after express-validator rules in a route. Responds 422 with field errors.
module.exports = (req, res, next) => {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  const details = result.array().map((e) => ({ field: e.path, message: e.msg }));
  next(new ApiError(422, 'Validation failed', details));
};
