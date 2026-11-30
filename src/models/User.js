const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
  {
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    name: { type: String, required: [true, 'Name is required'], trim: true, maxlength: 80 },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true, // one account per email across the platform (keeps login simple)
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email'],
    },
    password: { type: String, required: true, minlength: 8, select: false }, // hidden by default
    phone: { type: String, trim: true },
    role: { type: String, enum: ['ADMIN', 'INVENTORY_MANAGER', 'SALES_STAFF'], default: 'SALES_STAFF' },
    isOwner: { type: Boolean, default: false }, // the user created with the business
    isActive: { type: Boolean, default: true },
    lastLoginAt: Date,
    // Password reset: only the HASH of the emailed token is stored
    passwordResetToken: { type: String, select: false },
    passwordResetExpires: { type: Date, select: false },
    notificationPreferences: {
      lowStock: { type: Boolean, default: true },
      sales: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

// Hook: hash the password automatically whenever it is set/changed
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 12);
});

// Compare a plain password with the stored hash
userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

// Never include sensitive fields when converting to JSON
userSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.password;
    delete ret.passwordResetToken;
    delete ret.passwordResetExpires;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('User', userSchema);
