const router = require('express').Router();
const { body } = require('express-validator');
const c = require('../controllers/stockController');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const validate = require('../middleware/validateMiddleware');

router.use(protect, authorize('ADMIN', 'INVENTORY_MANAGER'));

const common = [
  body('product').isMongoId().withMessage('A valid product is required'),
  body('quantity').isInt({ min: 1 }).withMessage('Quantity must be a positive whole number'),
];

router.post('/in', [...common, body('unitCost').optional().isInt({ min: 0 }).withMessage('Cost must be paise (whole number)')], validate, c.stockIn);
router.post('/out', [...common, body('reason').optional().isString()], validate, c.stockOut);
router.get('/movements', c.listMovements);

module.exports = router;
