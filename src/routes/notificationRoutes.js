const router = require('express').Router();
const c = require('../controllers/notificationController');
const { protect } = require('../middleware/authMiddleware');

router.use(protect);
router.get('/', c.listNotifications);
router.patch('/read-all', c.markAllRead); // must be before /:id
router.patch('/:id/read', c.markRead);

module.exports = router;
