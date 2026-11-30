const router = require('express').Router();
const c = require('../controllers/reportController');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');

router.use(protect, authorize('ADMIN', 'INVENTORY_MANAGER'));
router.get('/dashboard', c.dashboard); // must be before /:name
router.get('/:name', c.getReport);

module.exports = router;
