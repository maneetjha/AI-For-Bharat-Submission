import sgMail from '@sendgrid/mail';
import nodemailer from 'nodemailer';

// ============================================================================
// EMAIL: SENDGRID (primary) OR GMAIL SMTP (fallback)
// SendGrid = one service for reset password, welcome, onboarding. No domain needed (Single Sender Verification).
// ============================================================================

let gmailTransporter: nodemailer.Transporter | null = null;

const getGmailTransporter = (): nodemailer.Transporter | null => {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) return null;
  if (!gmailTransporter) {
    gmailTransporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_APP_PASSWORD,
      },
    });
  }
  return gmailTransporter;
};

const getFromAddress = (): string => {
  return process.env.SENDGRID_FROM || process.env.EMAIL_FROM || process.env.GMAIL_USER || 'AI Counsellor';
};

// For best deliverability (avoid spam): use Domain Authentication in SendGrid and set SENDGRID_FROM to an address on that domain (e.g. noreply@yourdomain.com). See backend/SENDGRID_DELIVERABILITY.md.

// ============================================================================
// UNIFIED EMAIL SENDING FUNCTION
// ============================================================================

interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

const sendEmail = async (options: EmailOptions): Promise<boolean> => {
  console.log(`\n📧 [EMAIL] Sending email...`);
  console.log(`   To: ${options.to}`);
  console.log(`   Subject: ${options.subject}`);

  const useSendGrid = !!process.env.SENDGRID_API_KEY;
  const from = getFromAddress();
  console.log(`   Provider: ${useSendGrid ? 'SendGrid' : 'Gmail SMTP'}`);
  console.log(`   From: ${from}`);

  if (useSendGrid) {
    try {
      sgMail.setApiKey(process.env.SENDGRID_API_KEY!);
      const msg = {
        to: options.to,
        from: from.includes('<') ? from : `AI Counsellor <${from}>`,
        subject: options.subject,
        html: options.html,
        text: options.text || options.html.replace(/<[^>]*>/g, ''),
        ...(process.env.SENDGRID_REPLY_TO || process.env.EMAIL_REPLY_TO
          ? { replyTo: process.env.SENDGRID_REPLY_TO || process.env.EMAIL_REPLY_TO }
          : {}),
      };
      const [res] = await sgMail.send(msg);
      console.log(`✅ [EMAIL] Sent via SendGrid. Status: ${res.statusCode}`);
      console.log(`   Inbox (and spam): ${options.to}\n`);
      return true;
    } catch (error: any) {
      console.error('❌ [EMAIL] SendGrid FAILED:', error?.message ?? String(error));
      if (error?.response?.body) console.error('   Body:', JSON.stringify(error.response.body));
      return false;
    }
  }

  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    console.log('⚠️  No SendGrid API key and no Gmail config. Set SENDGRID_API_KEY or GMAIL_USER + GMAIL_APP_PASSWORD.');
    return false;
  }

  try {
    const transporter = getGmailTransporter();
    if (!transporter) return false;
    const info = await transporter.sendMail({
      from: from.includes('<') ? from : `AI Counsellor <${from}>`,
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text || options.html.replace(/<[^>]*>/g, ''),
    });
    const messageId = info?.messageId;
    if (messageId) {
      console.log(`✅ [EMAIL] Sent via Gmail. Message ID: ${messageId}`);
      console.log(`   Inbox (and spam): ${options.to}\n`);
      return true;
    }
    console.log(`⚠️  [EMAIL] Gmail accepted but no Message ID. Check inbox/spam: ${options.to}\n`);
    return true;
  } catch (error: any) {
    console.error('❌ [EMAIL] Gmail FAILED:', error?.message ?? String(error));
    if (error?.code) console.error('   Code:', error.code);
    if (error?.response) console.error('   SMTP response:', error.response);
    return false;
  }
};

// ============================================================================
// EMAIL TEMPLATES
// ============================================================================

// Base email template styles
const getEmailStyles = () => `
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      line-height: 1.6;
      color: #333;
      max-width: 600px;
      margin: 0 auto;
      padding: 20px;
      background-color: #f5f5f5;
    }
    .container {
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      padding: 30px;
      border-radius: 10px 10px 0 0;
      color: white;
    }
    .content {
      background: white;
      padding: 30px;
      border-radius: 0 0 8px 8px;
      color: #333;
    }
    .button {
      display: inline-block;
      padding: 12px 30px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      text-decoration: none;
      border-radius: 6px;
      margin: 20px 0;
      font-weight: bold;
    }
    .footer {
      margin-top: 20px;
      padding-top: 20px;
      border-top: 1px solid #eee;
      font-size: 12px;
      color: #666;
      text-align: center;
    }
  </style>
`;

// Welcome Email (on signup)
export const sendWelcomeEmail = async (email: string, fullName: string) => {
  try {
    console.log('\n📧 [DEBUG] sendWelcomeEmail called');
    console.log(`   Email: ${email}`);
    console.log(`   Full Name: ${fullName}`);

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        ${getEmailStyles()}
      </head>
      <body>
        <div class="container">
          <h1 style="margin: 0; color: white;">Welcome to AI Counsellor!</h1>
        </div>
        <div class="content">
          <h2>Hello ${fullName}! 👋</h2>
          <p>We're excited to have you on board! You've taken the first step towards making confident study-abroad decisions.</p>
          
          <h3>What's Next?</h3>
          <p>Complete your profile to unlock the full power of your AI Counsellor:</p>
          <ul>
            <li>📚 Share your academic background</li>
            <li>🎯 Set your study goals</li>
            <li>💰 Define your budget</li>
            <li>🌍 Choose your preferred countries</li>
          </ul>
          
          <a href="${process.env.FRONTEND_URL || 'http://localhost:5173'}/onboarding" class="button">Complete Your Profile</a>
          
          <p>Once you complete your profile, your AI Counsellor will be ready to guide you through your study-abroad journey!</p>
          
          <div class="footer">
            <p>Best regards,<br><strong>The AI Counsellor Team</strong></p>
            <p style="font-size: 11px; color: #999;">This is an automated email. Please do not reply.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    const text = `
      Welcome to AI Counsellor!
      
      Hello ${fullName}!
      
      We're excited to have you on board! You've taken the first step towards making confident study-abroad decisions.
      
      What's Next?
      Complete your profile to unlock the full power of your AI Counsellor:
      - Share your academic background
      - Set your study goals
      - Define your budget
      - Choose your preferred countries
      
      Complete your profile: ${process.env.FRONTEND_URL || 'http://localhost:5173'}/onboarding
      
      Once you complete your profile, your AI Counsellor will be ready to guide you through your study-abroad journey!
      
      Best regards,
      The AI Counsellor Team
    `;

    return await sendEmail({
      to: email,
      subject: 'Welcome to AI Counsellor! 🎓',
      html,
      text,
    });
  } catch (error: any) {
    console.error('❌ Exception sending welcome email:', error);
    return false;
  }
};

// Onboarding Completion Email
export const sendOnboardingCompleteEmail = async (email: string, fullName: string) => {
  try {
    console.log('\n📧 [DEBUG] sendOnboardingCompleteEmail called');
    console.log(`   Email: ${email}`);
    console.log(`   Full Name: ${fullName}`);

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        ${getEmailStyles()}
      </head>
      <body>
        <div class="container">
          <h1 style="margin: 0; color: white;">🎉 Profile Complete!</h1>
        </div>
        <div class="content">
          <h2>Congratulations, ${fullName}!</h2>
          <p>You've successfully completed your profile setup. Your AI Counsellor is now ready to guide you!</p>
          
          <h3>What You Can Do Now:</h3>
          <ul>
            <li>🤖 <strong>Chat with your AI Counsellor</strong> - Get personalized guidance</li>
            <li>🏫 <strong>Discover Universities</strong> - Find the perfect match for your profile</li>
            <li>⭐ <strong>Shortlist & Lock</strong> - Make confident decisions</li>
            <li>📋 <strong>Get Application Guidance</strong> - Step-by-step support</li>
          </ul>
          
          <a href="${process.env.FRONTEND_URL || 'http://localhost:5173'}/dashboard" class="button">Start Your Journey</a>
          
          <p>Your AI Counsellor understands your profile and is ready to help you make informed study-abroad decisions.</p>
          
          <div class="footer">
            <p>Best regards,<br><strong>The AI Counsellor Team</strong></p>
            <p style="font-size: 11px; color: #999;">This is an automated email. Please do not reply.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    const text = `
      Profile Complete!
      
      Congratulations, ${fullName}!
      
      You've successfully completed your profile setup. Your AI Counsellor is now ready to guide you!
      
      What You Can Do Now:
      - Chat with your AI Counsellor - Get personalized guidance
      - Discover Universities - Find the perfect match for your profile
      - Shortlist & Lock - Make confident decisions
      - Get Application Guidance - Step-by-step support
      
      Start your journey: ${process.env.FRONTEND_URL || 'http://localhost:5173'}/dashboard
      
      Your AI Counsellor understands your profile and is ready to help you make informed study-abroad decisions.
      
      Best regards,
      The AI Counsellor Team
    `;

    return await sendEmail({
      to: email,
      subject: 'Your AI Counsellor is Ready! 🚀',
      html,
      text,
    });
  } catch (error: any) {
    console.error('❌ Exception sending onboarding complete email:', error);
    return false;
  }
};

// Password Reset Email
export const sendPasswordResetEmail = async (email: string, resetLink: string) => {
  try {
    console.log('\n📧 [DEBUG] sendPasswordResetEmail called');
    console.log(`   Email: ${email}`);

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        ${getEmailStyles()}
      </head>
      <body>
        <div class="container">
          <h1 style="margin: 0; color: white;">Reset Your Password</h1>
        </div>
        <div class="content">
          <h2>Hello,</h2>
          <p>We received a request to reset your password for your AI Counsellor account.</p>
          <p>Click the button below to reset your password:</p>
          
          <a href="${resetLink}" class="button">Reset Password</a>
          
          <p>Or copy and paste this link into your browser:</p>
          <p style="word-break: break-all; color: #667eea; background: #f5f5f5; padding: 10px; border-radius: 4px;">${resetLink}</p>
          
          <p><strong>⚠️ This link will expire in 1 hour.</strong></p>
          <p>If you didn't request a password reset, please ignore this email. Your password will remain unchanged.</p>
          
          <div class="footer">
            <p>Best regards,<br><strong>The AI Counsellor Team</strong></p>
            <p style="font-size: 11px; color: #999;">This is an automated email. Please do not reply.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    const text = `
      Reset Your Password - AI Counsellor
      
      Hello,
      
      We received a request to reset your password for your AI Counsellor account.
      
      Click the link below to reset your password:
      ${resetLink}
      
      This link will expire in 1 hour.
      
      If you didn't request a password reset, please ignore this email. Your password will remain unchanged.
      
      Best regards,
      The AI Counsellor Team
    `;

    return await sendEmail({
      to: email,
      subject: 'Reset Your Password - AI Counsellor',
      html,
      text,
    });
  } catch (error: any) {
    console.error('❌ Exception sending password reset email:', error);
    console.log(`Fallback: Reset link for ${email}: ${resetLink}`);
    return false;
  }
};
