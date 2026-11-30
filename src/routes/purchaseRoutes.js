const router = require('express').Router();
const { body } = require('express-validator');
const c = require('../controllers/purchaseController');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const validate = require('../middleware/validateMiddleware');

router.use(protect, authorize('ADMIN', 'INVENTORY_MANAGER'));

const itemRules = (optional) => {
  const items = body('items');
  return [
    (optional ? items.optional() : items).isArray({ min: 1 }).withMessage('Add at least one item'),
    body('items.*.product').isMongoId().withMessage('Invalid product'),
    body('items.*.quantity').isInt({ min: 1 }).withMessage('Quantity must be a positive whole number'),
    body('items.*.unitCost').optional().isInt({ min: 0 }).withMessage('Unit cost must be paise'),
  ];
};

router.get('/', c.listPurchases);
router.post('/', [body('supplier').isMongoId().withMessage('Supplier is required'), ...itemRules(false)], validate, c.createPurchase);
router.get('/:id', c.getPurchase);
router.put('/:id', [body('supplier').optional().isMongoId(), ...itemRules(true)], validate, c.updatePurchase);
router.patch('/:id/status', [body('status').isIn(['ORDERED', 'CANCELLED']).withMessage('Status must be ORDERED or CANCELLED')], validate, c.updateStatus);
router.post('/:id/receive', [body('items').optional().isArray(), body('items.*.product').optional().isMongoId(), body('items.*.quantity').optional().isInt({ min: 1 })], validate, c.receivePurchase);

module.exports = router;
