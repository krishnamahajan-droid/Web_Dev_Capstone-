const router = require('express').Router();
const { body } = require('express-validator');
const rateLimit = require('express-rate-limit');
const c = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');
const validate = require('../middleware/validateMiddleware');

// Slow down brute-force attempts on login/register/forgot (relaxed outside production)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'production' ? 20 : 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many attempts. Try again later.' },
});

const password = (field = 'password') =>
  body(field).isLength({ min: 8 }).withMessage('Password must be at least 8 characters');

router.post('/register', authLimiter, [
  body('businessName').trim().notEmpty().withMessage('Business name is required'),
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().withMessage('Valid email is required'),
  password(),
], validate, c.register);

router.post('/login', authLimiter, [
  body('email').isEmail().withMessage('Valid email is required'),
  body('password').notEmpty().withMessage('Password is required'),
], validate, c.login);

router.post('/refresh', c.refresh);
router.post('/logout', c.logout);
router.get('/me', protect, c.me);
router.put('/profile', protect, [body('name').optional().trim().notEmpty()], validate, c.updateProfile);
router.put('/change-password', protect, [
  body('currentPassword').notEmpty().withMessage('Current password is required'),
  password('newPassword'),
], validate, c.changePassword);
router.post('/forgot-password', authLimiter, [body('email').isEmail().withMessage('Valid email is required')], validate, c.forgotPassword);
router.post('/reset-password/:token', authLimiter, [password()], validate, c.resetPassword);

module.exports = router;
