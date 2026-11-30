const router = require('express').Router();
const { body } = require('express-validator');
const c = require('../controllers/businessController');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const validate = require('../middleware/validateMiddleware');

router.use(protect);
router.get('/', c.getBusiness);
router.put('/', authorize('ADMIN'), [
  body('name').optional().trim().notEmpty(),
  body('settings.taxRatePercent').optional().isFloat({ min: 0, max: 100 }).withMessage('Tax must be 0-100'),
  body('settings.defaultLowStockThreshold').optional().isInt({ min: 0 }),
], validate, c.updateBusiness);

module.exports = router;
