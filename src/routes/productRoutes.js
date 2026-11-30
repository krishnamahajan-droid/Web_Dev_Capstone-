const router = require('express').Router();
const { body } = require('express-validator');
const c = require('../controllers/productController');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const validate = require('../middleware/validateMiddleware');

const rules = (isUpdate) => {
  const opt = (chain) => (isUpdate ? chain.optional() : chain);
  return [
    opt(body('name').trim().notEmpty().withMessage('Name is required')),
    opt(body('sku').trim().notEmpty().withMessage('SKU is required')),
    opt(body('sellingPrice').isInt({ min: 0 }).withMessage('Selling price must be a whole number of paise')),
    body('costPrice').optional().isInt({ min: 0 }).withMessage('Cost price must be a whole number of paise'),
    body('minStockThreshold').optional().isInt({ min: 0 }).withMessage('Threshold must be a whole number'),
    body('initialStock').optional().isInt({ min: 0 }).withMessage('Initial stock must be a whole number'),
  ];
};

router.use(protect);
// Everyone (incl. sales staff) can browse products and check availability
router.get('/', c.listProducts);
router.get('/:id', c.getProduct);
// Only admin / inventory manager can change them
router.post('/', authorize('ADMIN', 'INVENTORY_MANAGER'), rules(false), validate, c.createProduct);
router.put('/:id', authorize('ADMIN', 'INVENTORY_MANAGER'), rules(true), validate, c.updateProduct);
router.delete('/:id', authorize('ADMIN', 'INVENTORY_MANAGER'), c.deleteProduct);

module.exports = router;
