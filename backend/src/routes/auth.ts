import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import passport from 'passport';
import prisma from '../config/database.js';
import { authenticateToken, AuthRequest } from '../middleware/auth.js';
import { initializeGoogleStrategy } from '../config/passport.js';
import { sendWelcomeEmail, sendOnboardingCompleteEmail, sendPasswordResetEmail } from '../utils/email.js';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

// Signup (email/password): direct signup without OTP verification
router.post('/signup', async (req, res) => {
  try {
    const { fullName, email, password } = req.body;

    // Validation
    if (!fullName || !email || !password) {
      return res.status(400).json({ message: 'All fields are required' });
    }

    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();

    // Check if user exists
    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      return res.status(400).json({ message: 'User with this email already exists' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user (OTP temporarily disabled)
    const user = await prisma.user.create({
      data: {
        fullName: fullName.trim(),
        email: normalizedEmail,
        password: hashedPassword,
        onboardingCompleted: false,
        emailVerified: true,
        otpCodeHash: null,
        otpExpiresAt: null,
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        onboardingCompleted: true,
      },
    });

    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '7d' });
    sendWelcomeEmail(user.email, user.fullName).catch(console.error);

    res.status(201).json({
      message: 'Signup successful',
      token,
      user,
      onboardingCompleted: user.onboardingCompleted,
    });
  } catch (error: any) {
    console.error('Signup error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// OTP verification is temporarily disabled.
router.post('/verify-email', async (req, res) => {
  return res.status(410).json({ message: 'Email verification is currently disabled. Please log in directly.' });
});

// OTP resend is temporarily disabled.
router.post('/resend-otp', async (req, res) => {
  return res.status(410).json({ message: 'Email verification is currently disabled. Please log in directly.' });
});

// Login (block if email signup not yet verified)
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validation
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();

    // Find user
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    // Check password (skip for OAuth users)
    if (user.password) {
      const isValidPassword = await bcrypt.compare(password, user.password);
      if (!isValidPassword) {
        return res.status(401).json({ message: 'Invalid email or password' });
      }
    } else {
      return res.status(401).json({ message: 'Please sign in with Google' });
    }

    // If profile exists, user has completed onboarding even if flag drifted.
    let onboardingCompleted = user.onboardingCompleted;
    if (!onboardingCompleted) {
      const profileExists = await prisma.profile.findUnique({
        where: { userId: user.id },
        select: { userId: true },
      });
      if (profileExists) {
        onboardingCompleted = true;
        await prisma.user.update({
          where: { id: user.id },
          data: { onboardingCompleted: true },
        });
      }
    }

    // Generate token
    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '7d' });

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        onboardingCompleted,
      },
      onboardingCompleted,
    });
  } catch (error: any) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Google OAuth routes
router.get('/google', (req, res, next) => {
  // Check if Google OAuth is configured
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(501).json({
      message: 'Google OAuth not configured. Please set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in your .env file.'
    });
  }

  // Initialize strategy if not already initialized (lazy initialization)
  if (!initializeGoogleStrategy()) {
    return res.status(500).json({
      message: 'Failed to initialize Google OAuth. Please check your configuration.'
    });
  }

  passport.authenticate('google', { scope: ['profile', 'email'] })(req, res, next);
});

router.get(
  '/google/callback',
  (req, res, next) => {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    // Ensure Google strategy is registered (callback can hit before /google in same process)
    if (!initializeGoogleStrategy()) {
      return res.redirect(`${frontendUrl}/login?error=google_auth_failed`);
    }
    passport.authenticate('google', {
      session: false,
      failureRedirect: `${frontendUrl}/login?error=google_auth_failed`
    })(req, res, next);
  },
  async (req, res) => {
    try {
      const user = req.user as any;

      if (!user) {
        return res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?error=google_auth_failed`);
      }

      // Generate JWT token
      const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';
      const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '7d' });

      // Redirect to frontend callback handler with token
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
      res.redirect(`${frontendUrl}/auth/callback?token=${token}`);
    } catch (error: any) {
      console.error('Google OAuth callback error:', error);
      res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:5173'}/login?error=google_auth_failed`);
    }
  }
);

// Forgot Password
router.post('/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    // Check if user exists
    const user = await prisma.user.findUnique({
      where: { email },
    });

    // Always log the request (for debugging)
    console.log('\n=== PASSWORD RESET REQUEST ===');
    console.log(`Email: ${email}`);
    console.log(`User exists: ${user ? 'Yes' : 'No'}`);

    // Always return success (security best practice - don't reveal if email exists)
    if (user) {
      // Generate reset token
      const resetToken = jwt.sign(
        { userId: user.id, type: 'password-reset' },
        process.env.JWT_SECRET || 'your-secret-key-change-in-production',
        { expiresIn: '1h' } // Token expires in 1 hour
      );

      // Store reset token (in production, store in database with expiry)
      // For now, we'll just log it for testing
      const resetLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/reset-password?token=${resetToken}`;

      console.log(`Reset Link: ${resetLink}`);
      console.log(`Token (for testing): ${resetToken}`);
      console.log('==============================\n');

      // Send password reset email
      const emailSent = await sendPasswordResetEmail(user.email, resetLink);
      if (emailSent) {
        console.log(`✅ Password reset email sent to ${user.email}`);
      } else {
        console.log(`⚠️  Email not sent (check email configuration). Reset link logged above.`);
      }
    } else {
      console.log('No user found with this email (not sending reset link for security)');
      console.log('==============================\n');
    }

    res.json({
      message: 'If an account exists with this email, a password reset link has been sent.',
      // For development/testing: include additional info (remove in production!)
      ...(process.env.NODE_ENV === 'development' && {
        _dev: {
          note: 'This is only shown in development mode',
          userExists: !!user,
          ...(user && {
            resetLink: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/reset-password?token=${jwt.sign(
              { userId: user.id, type: 'password-reset' },
              process.env.JWT_SECRET || 'your-secret-key-change-in-production',
              { expiresIn: '1h' }
            )}`,
          }),
        },
      }),
    });
  } catch (error: any) {
    console.error('Forgot password error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Reset Password (using token from email)
router.post('/reset-password', async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    if (!token || !newPassword) {
      return res.status(400).json({ message: 'Token and new password are required' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    // Verify token
    const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';
    let decoded: any;

    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (error) {
      return res.status(400).json({ message: 'Invalid or expired reset token' });
    }

    // Check if token is for password reset
    if (decoded.type !== 'password-reset') {
      return res.status(400).json({ message: 'Invalid token type' });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Update user password
    await prisma.user.update({
      where: { id: decoded.userId },
      data: { password: hashedPassword },
    });

    res.json({
      message: 'Password reset successful. You can now login with your new password.',
    });
  } catch (error: any) {
    console.error('Reset password error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Get current user
router.get('/me', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        onboardingCompleted: true,
        createdAt: true,
        password: true, // presence indicates email/password account (vs OAuth)
      },
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    let onboardingCompleted = user.onboardingCompleted;
    if (!onboardingCompleted) {
      const profileExists = await prisma.profile.findUnique({
        where: { userId: user.id },
        select: { userId: true },
      });
      if (profileExists) {
        onboardingCompleted = true;
        await prisma.user.update({
          where: { id: user.id },
          data: { onboardingCompleted: true },
        });
      }
    }

    const { password: _, ...safe } = user;
    res.json({ user: { ...safe, onboardingCompleted }, hasPassword: !!user.password });
  } catch (error: any) {
    console.error('Get user error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Update current user (name, email)
router.patch('/me', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { fullName, email } = req.body;

    if (!fullName || typeof fullName !== 'string' || fullName.trim().length === 0) {
      return res.status(400).json({ message: 'Full name is required' });
    }
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ message: 'Valid email is required' });
    }

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();

    const existing = await prisma.user.findUnique({
      where: { id: userId },
    });
    if (!existing) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (existing.email !== trimmedEmail) {
      const taken = await prisma.user.findUnique({
        where: { email: trimmedEmail },
      });
      if (taken) {
        return res.status(400).json({ message: 'Email is already in use' });
      }
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: { fullName: trimmedName, email: trimmedEmail },
      select: { id: true, fullName: true, email: true, onboardingCompleted: true },
    });

    res.json({ message: 'Profile updated', user });
  } catch (error: any) {
    console.error('Update user error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Change password (email/password accounts only)
router.post('/change-password', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current password and new password are required' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, password: true },
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    if (!user.password) {
      return res.status(400).json({ message: 'Password cannot be changed for accounts signed in with Google' });
    }

    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) {
      return res.status(401).json({ message: 'Current password is incorrect' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    res.json({ message: 'Password updated successfully' });
  } catch (error: any) {
    console.error('Change password error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Test email endpoint (for debugging)
router.post('/test-email', async (req, res) => {
  try {
    const { email, fullName } = req.body;

    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }

    console.log('\n🧪 [TEST] Testing welcome email...');
    const result = await sendWelcomeEmail(email, fullName || 'Test User');

    res.json({
      success: result,
      message: result
        ? 'Test email sent! Check your inbox.'
        : 'Email not sent. Check backend console for details.',
    });
  } catch (error: any) {
    console.error('Test email error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
});

export default router;
