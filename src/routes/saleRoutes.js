const router = require('express').Router();
const { body } = require('express-validator');
const c = require('../controllers/saleController');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const validate = require('../middleware/validateMiddleware');

router.use(protect);

// All roles can sell. Sales staff only see their own history (enforced in the controller).
router.post('/', [
  body('items').isArray({ min: 1 }).withMessage('Add at least one item'),
  body('items.*.product').isMongoId().withMessage('Invalid product'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('Quantity must be a positive whole number'),
  body('paymentMethod').optional().isIn(['CASH', 'UPI', 'CARD', 'OTHER']).withMessage('Invalid payment method'),
  body('discountPercent').optional().isFloat({ min: 0, max: 100 }).withMessage('Discount must be 0-100'),
  body('discountAmount').optional().isInt({ min: 0 }).withMessage('Discount amount must be paise'),
  body('taxPercent').optional().isFloat({ min: 0, max: 100 }).withMessage('Tax must be 0-100'),
], validate, c.createSale);
router.get('/', c.listSales);
router.get('/:id', c.getSale);
router.post('/:id/cancel', authorize('ADMIN', 'INVENTORY_MANAGER'), [body('status').optional().isIn(['CANCELLED', 'REFUNDED'])], validate, c.cancelSale);

module.exports = router;
