import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import type { Profile } from 'passport-google-oauth20';
import prisma from './database.js';
import { sendWelcomeEmail } from '../utils/email.js';

// Initialize Google OAuth strategy only if credentials are available
// This is called lazily when needed, not at module load time
let googleStrategyInitialized = false;

const initializeGoogleStrategy = () => {
  if (googleStrategyInitialized) {
    return true;
  }

  const clientID = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const callbackURL = process.env.GOOGLE_CALLBACK_URL || 'http://localhost:5001/api/auth/google/callback';

  if (!clientID || !clientSecret) {
    console.warn('Google OAuth credentials not configured. Google sign-in will be disabled.');
    return false;
  }

  try {
    passport.use(
      'google',
      new (GoogleStrategy as any)(
        { clientID, clientSecret, callbackURL },
        async (accessToken: string, refreshToken: string, profile: Profile, done: (err: Error | null, user?: unknown) => void) => {
          try {
            // Check if user exists with this Google ID
            let user = await prisma.user.findUnique({
              where: { googleId: profile.id },
            });

            if (user) {
              // User exists, return user
              return done(null, user);
            }

            // Check if user exists with this email
            const email = profile.emails?.[0]?.value;
            if (email) {
              user = await prisma.user.findUnique({
                where: { email },
              });

              if (user) {
                // Update existing user with Google ID; mark email verified (Google already verified it)
                user = await prisma.user.update({
                  where: { id: user.id },
                  data: { googleId: profile.id, emailVerified: true, otpCodeHash: null, otpExpiresAt: null },
                });
                return done(null, user);
              }
            }

            // Create new user (Google signup: no OTP needed, email is verified by Google)
            user = await prisma.user.create({
              data: {
                fullName: profile.displayName || profile.name?.givenName + ' ' + profile.name?.familyName || 'User',
                email: email || '',
                googleId: profile.id,
                password: null, // OAuth users don't have passwords
                onboardingCompleted: false,
                emailVerified: true, // Google already verified the email
              },
            });

            // Send welcome email (async, don't wait)
            if (user.email) {
              sendWelcomeEmail(user.email, user.fullName).catch(console.error);
            }

            return done(null, user);
          } catch (error: any) {
            return done(error, undefined);
          }
        }
      )
    );
    googleStrategyInitialized = true;
    return true;
  } catch (error) {
    console.error('Failed to initialize Google OAuth strategy:', error);
    return false;
  }
};

// Export function to initialize strategy
export { initializeGoogleStrategy };

// Serialize user for session
passport.serializeUser((user: any, done) => {
  done(null, user.id);
});

// Deserialize user from session
passport.deserializeUser(async (id: string, done) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        email: true,
        onboardingCompleted: true,
      },
    });
    done(null, user);
  } catch (error) {
    done(error, undefined);
  }
});

export default passport;
