const router = require('express').Router();
const { body } = require('express-validator');
const c = require('../controllers/employeeController');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const validate = require('../middleware/validateMiddleware');

const roleRule = (optional) => {
  const r = body('role');
  return (optional ? r.optional() : r).isIn(['ADMIN', 'INVENTORY_MANAGER', 'SALES_STAFF']).withMessage('Invalid role');
};

router.use(protect, authorize('ADMIN')); // whole module is admin-only

router.get('/', c.listEmployees);
router.post('/', [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().withMessage('Valid email is required'),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  roleRule(false),
], validate, c.createEmployee);
router.put('/:id', [
  roleRule(true),
  body('isActive').optional().isBoolean(),
  body('password').optional().isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
], validate, c.updateEmployee);
router.get('/:id/activity', c.employeeActivity);

module.exports = router;
