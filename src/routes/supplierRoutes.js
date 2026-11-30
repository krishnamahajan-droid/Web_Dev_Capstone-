const router = require('express').Router();
const { body } = require('express-validator');
const c = require('../controllers/supplierController');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const validate = require('../middleware/validateMiddleware');

const staff = authorize('ADMIN', 'INVENTORY_MANAGER');
router.use(protect, staff); // suppliers are hidden from sales staff

router.get('/', c.listSuppliers);
router.get('/:id', c.getSupplier);
router.get('/:id/purchases', c.supplierPurchases);
router.post('/', [body('name').trim().notEmpty().withMessage('Supplier name is required'), body('email').optional({ values: 'falsy' }).isEmail().withMessage('Invalid email')], validate, c.createSupplier);
router.put('/:id', [body('name').optional().trim().notEmpty(), body('email').optional({ values: 'falsy' }).isEmail().withMessage('Invalid email')], validate, c.updateSupplier);
router.delete('/:id', c.deleteSupplier);

module.exports = router;
