const router = require('express').Router();
const { body } = require('express-validator');
const c = require('../controllers/categoryController');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const validate = require('../middleware/validateMiddleware');

router.use(protect);
router.get('/', c.listCategories);
router.get('/:id', c.getCategory);
router.post('/', authorize('ADMIN', 'INVENTORY_MANAGER'), [body('name').trim().notEmpty().withMessage('Category name is required')], validate, c.createCategory);
router.put('/:id', authorize('ADMIN', 'INVENTORY_MANAGER'), [body('name').optional().trim().notEmpty()], validate, c.updateCategory);
router.delete('/:id', authorize('ADMIN', 'INVENTORY_MANAGER'), c.deleteCategory);

module.exports = router;
