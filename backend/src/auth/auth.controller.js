import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { Resend } from "resend";
import { normalizeEmail } from "../lib/emailNormalize.js";
import { suggestEmailFix } from "../lib/emailTypo.js";
import prisma from "../lib/prisma.js";
import { deleteUserData } from "../lib/deleteUserData.js";
import { signToken } from "../lib/authToken.js";

const resend = new Resend(process.env.RESEND_API_KEY);

// Sender — must be on the Resend-verified domain (send.amazmade.com)
const FROM_EMAIL = "AutoAI <noreply@send.amazmade.com>";

// Simple profanity filter — no external package needed
const BANNED_WORDS = [
  "fuck", "shit", "ass", "bitch", "dick", "cock", "pussy",
  "cunt", "bastard", "nigger", "nigga", "faggot", "retard",
  "whore", "slut", "piss", "crap", "douche"
];

const isProfane = (text) => {
  if (!text) return false;
  const lower = text.toLowerCase();
  return BANNED_WORDS.some(word => lower.includes(word));
};

// Shared password check — one source of truth for all password rules.
// 1.0.33: 10+ characters, no number/symbol rules (12/20 funnel: 21 symbol and
// 9 number blocks even with the checklist). The old rule (8+ with a number and
// a symbol) is still accepted so 1.0.32's in-app check never passes a password
// the server then rejects. Drop LEGACY once 1.0.32 is gone.
const MIN_PASSWORD_LENGTH = 10;
const LEGACY_SPECIAL = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/;
const validatePassword = (password) => {
  if (typeof password !== "string") return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length >= MIN_PASSWORD_LENGTH) return null;
  if (password.length >= 8 && /[0-9]/.test(password) && LEGACY_SPECIAL.test(password)) return null; // 1.0.32 rule
  return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
};

// Basic email format check — blocks garbage like "Capshaw" or "Lukas@789"
const isValidEmail = (email) =>
  typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

// Disposable/temp-mail domains — common services bots and spam scripts use
// specifically because they don't require a real inbox. This is a small,
// hand-maintained list covering the most common services; not exhaustive,
// but it directly targets the exact pattern seen in tonight's spam
// signups (e.g. fygdwyv@emel.com). Cheap to extend later — just add
// domains to this array, no schema or infrastructure change needed.
const DISPOSABLE_EMAIL_DOMAINS = [
  "emel.com", "mailinator.com", "guerrillamail.com", "10minutemail.com",
  "tempmail.com", "temp-mail.org", "throwawaymail.com", "yopmail.com",
  "trashmail.com", "getnada.com", "fakeinbox.com", "sharklasers.com",
  "maildrop.cc", "mintemail.com", "dispostable.com", "spamgourmet.com",
];

const isDisposableEmail = (email) => {
  const domain = email.split("@")[1]?.toLowerCase().trim();
  return domain ? DISPOSABLE_EMAIL_DOMAINS.includes(domain) : false;
};

// REGISTER
export const register = async (req, res) => {
  try {
    const { password, name, role, referralCode } = req.body;
    const email = (req.body.email || "").trim();

    if (!isValidEmail(email)) {
      return res.status(400).json({ message: "Please enter a valid email address." });
    }

    if (isDisposableEmail(email)) {
      return res.status(400).json({ message: "Please use a real, permanent email address to sign up." });
    }

    // Typo'd big-provider address (gmail.comn, gmail.coms...) can never get
    // the verification code. Reject with the fix so older app builds that
    // don't check client-side still show the person what went wrong.
    const emailFix = suggestEmailFix(email);
    if (emailFix) {
      return res.status(400).json({ message: `That email looks mistyped. Did you mean ${emailFix}?`, suggestedEmail: emailFix });
    }

    if (isProfane(name)) {
      return res.status(400).json({ message: "Username contains inappropriate language. Please choose a different name." });
    }

    if (!name || name.trim().length < 2 || name.trim().length > 30) {
      return res.status(400).json({ message: "Username must be between 2 and 30 characters." });
    }

    const passwordError = validatePassword(password);
    if (passwordError) {
      return res.status(400).json({ message: passwordError });
    }

    const existing = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });
    if (existing) {
      return res.status(400).json({ message: "Email already in use" });
    }

    // Same inbox, different spelling (john+2@gmail.com, j.ohn@gmail.com) counts
    // as the same address — one inbox, one account.
    const emailNormalized = normalizeEmail(email);
    const aliasTaken = await prisma.user.findFirst({
      where: { emailNormalized },
      select: { id: true },
    });
    if (aliasTaken) {
      return res.status(400).json({ message: "Email already in use" });
    }

    // Banned list is matched on the normalized form too, so a banned person
    // can't get back in with an alias of the same address.
    const bannedRows = await prisma.bannedEmail.findMany({ select: { email: true } });
    const banned = bannedRows.some((b) => normalizeEmail(b.email) === emailNormalized);
    if (banned) {
      return res.status(403).json({ message: "This email address is not permitted to register." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const verificationCode = crypto.randomInt(100000, 999999).toString();
    const verificationCodeExpiry = new Date(Date.now() + 1000 * 60 * 15); // 15 min

    // If a referral code was provided, look up the referrer. Invalid or
    // missing codes are silently ignored — a bad code shouldn't block
    // registration, it just means no referral relationship gets set.
    let referredById = null;
    // Codes are stored uppercase. Some Android keyboards ignore
    // autoCapitalize, and pasted codes can carry spaces, so normalize first.
    const cleanReferralCode = typeof referralCode === "string"
      ? referralCode.replace(/\s+/g, "").toUpperCase()
      : "";
    if (cleanReferralCode) {
      const referrer = await prisma.user.findUnique({
        where: { referralCode: cleanReferralCode },
        select: { id: true, email: true },
      });
      // Referring yourself through an alias of your own inbox earns nothing.
      if (referrer && normalizeEmail(referrer.email) !== emailNormalized) {
        referredById = referrer.id;
      }
    }

    // Generate this new user's own referral code — no DB-level default
    // anymore, so it has to happen here explicitly.
    let myReferralCode;
    let codeAttempts = 0;
    do {
      myReferralCode = crypto.randomBytes(4).toString("hex").toUpperCase().slice(0, 6);
      const existing = await prisma.user.findUnique({ where: { referralCode: myReferralCode } });
      if (!existing) break;
      codeAttempts++;
    } while (codeAttempts < 5);
    
    const user = await prisma.user.create({
      data: {
        email,
        emailNormalized,
        password: hashedPassword,
        name,
        role: role || "DIYER",
        emailVerified: false,
        verificationToken: verificationCode,
        verificationCodeExpiry,
        referredById,
        referralCode: myReferralCode,
      },
    });

    // Send verification code email
    const { error } = await resend.emails.send({
      to: email,
      from: FROM_EMAIL,
      subject: "Your AutoAI Verification Code 🚗",
      html: `
        <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; background: #050509; color: white; padding: 32px; border-radius: 16px;">
          <h2 style="color: #345bff;">AutoAI™</h2>
          <p>Welcome to Automotive AI! Enter this code in the app to activate your account:</p>
          <div style="background: #111; border: 2px solid #345bff; border-radius: 12px; padding: 20px; text-align: center; margin: 20px 0;">
            <span style="font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #345bff;">${verificationCode}</span>
          </div>
          <p style="color: #6b7280; font-size: 13px;">This code expires in 15 minutes. If you didn't create an account, ignore this email.</p>
        </div>
      `,
    });
    if (error) throw error;

    res.json({
      message: "Account created! Please check your email to verify your account.",
      needsVerification: true,
    });
  } catch (err) {
    console.error("REGISTER ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// LOGIN
export const login = async (req, res) => {
  try {
    const { password } = req.body;
    // Case-insensitive + trimmed, matching register()'s lookup and the
    // ban scripts. Previously findUnique({ where: { email } }) was an
    // exact-match lookup, so an account stored as "Shontubiswas10@..."
    // (or any mixed-case signup) couldn't log back in with a differently
    // cased or whitespace-padded email even though registration and
    // banning both already treated email as case-insensitive.
    const email = (req.body.email || "").trim();

    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });
    if (!user) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    if (user.isBanned) {
      return res.status(403).json({ message: "This account has been banned." });
    }

    if (!user.emailVerified) {
      return res.status(403).json({ 
        message: "Please verify your email before logging in. Check your inbox!",
        needsVerification: true,
      });
    }

    const token = signToken(user);

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        profilePhoto: user.profilePhoto,
        repPoints: user.repPoints,
        isAdmin: user.isAdmin,
        location: user.location,
        isVerified: user.isVerified,
        isCertified: user.isCertified,
        isBanned: user.isBanned,
        hasCompletedOnboarding: user.hasCompletedOnboarding,
        referralCode: user.referralCode,
      },
    });
    
  } catch (err) {
    console.error("LOGIN ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// ME
export const me = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        profilePhoto: true,
        repPoints: true,
        isVerified: true, isCertified: true,
        isBanned: true,
        isAdmin: true,
        location: true,
        phone: true,
        hasCompletedOnboarding: true,
      },
    });

    res.json({ user });
  } catch (err) {
    console.error("ME ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// DELETE ACCOUNT
export const deleteAccount = async (req, res) => {
  try {
    const userId = req.user.id;

    await deleteUserData(prisma, userId);

    res.json({ success: true });
  } catch (err) {
    console.error("DELETE ACCOUNT ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// FORGOT PASSWORD
export const forgotPassword = async (req, res) => {
  try {
    const email = (req.body.email || "").trim();

    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });
    if (!user) {
      return res.json({ message: "If that email exists, a reset link has been sent." });
    }

    const token = crypto.randomBytes(32).toString("hex");
    const expiry = new Date(Date.now() + 1000 * 60 * 60); // 1 hour

    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetToken: token,
        resetTokenExpiry: expiry,
      },
    });

    // PUBLIC_API_URL (Railway variable) = https://api.automotiveai.app once the
    // custom domain is verified; until then the Railway URL keeps working.
    const apiBase = (process.env.PUBLIC_API_URL || "https://automotive-ai-production.up.railway.app").replace(/\/+$/, "");
    const resetLink = `${apiBase}/api/auth/reset-password-redirect?token=${token}`;

    const { error } = await resend.emails.send({
      to: email,
      from: FROM_EMAIL,
      subject: "Reset Your AutoAI Password 🔧",
      html: `
        <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; background: #050509; color: white; padding: 32px; border-radius: 16px;">
          <h2 style="color: #345bff;">AutoAI™</h2>
          <p>You requested a password reset. Tap the button below to set a new password.</p>
          <p>This link expires in <strong>1 hour</strong>.</p>
          <a href="${resetLink}" style="display: inline-block; background: #345bff; color: white; padding: 14px 28px; border-radius: 12px; text-decoration: none; font-weight: bold; margin: 20px 0;">
            Reset My Password
          </a>
          <p style="color: #6b7280; font-size: 13px;">If you didn't request this, ignore this email. Your password won't change.</p>
        </div>
      `,
    });
    if (error) throw error;

    res.json({ message: "If that email exists, a reset link has been sent." });
  } catch (err) {
    console.error("FORGOT PASSWORD ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// RESET PASSWORD
export const resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      return res.status(400).json({ message: passwordError });
    }
    const user = await prisma.user.findFirst({
      where: {
        resetToken: token,
        resetTokenExpiry: { gt: new Date() },
      },
    });

    if (!user) {
      return res.status(400).json({ message: "Invalid or expired reset link." });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        resetToken: null,
        resetTokenExpiry: null,
      },
    });

    res.json({ message: "Password reset successfully!" });
  } catch (err) {
    console.error("RESET PASSWORD ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// RESET PASSWORD REDIRECT (HTTPS intermediary page)
export const resetPasswordRedirect = async (req, res) => {
  try {
    // Helmet's default CSP blocks the inline <script> this page needs for
    // the desktop password-reset form. Loosen it just for this route —
    // rest of the API keeps Helmet's default strict policy untouched.
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';"
    );
    
    const { token } = req.query;

    if (!token) {
      return res.status(400).send(`
        <!DOCTYPE html>
        <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
          <title>Invalid Link — AutoAI</title>
          <style>
            body { background: #050509; color: white; font-family: sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; text-align: center; padding: 20px; }
            h1 { color: #ef4444; font-size: 32px; margin-bottom: 12px; }
            p { color: #9ca3af; margin-bottom: 32px; }
          </style>
        </head>
        <body>
          <div>
            <h1>❌ Invalid Link</h1>
            <p>This password reset link is missing required information. Please request a new one from the app.</p>
          </div>
        </body>
        </html>
      `);
    }

    const user = await prisma.user.findFirst({
      where: {
        resetToken: token,
        resetTokenExpiry: { gt: new Date() },
      },
    });

    if (!user) {
      return res.status(400).send(`
        <!DOCTYPE html>
        <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
          <title>Link Expired — AutoAI</title>
          <style>
            body { background: #050509; color: white; font-family: sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; text-align: center; padding: 20px; }
            h1 { color: #ef4444; font-size: 32px; margin-bottom: 12px; }
            p { color: #9ca3af; margin-bottom: 32px; }
          </style>
        </head>
        <body>
          <div>
            <h1>❌ Link Expired</h1>
            <p>This password reset link is invalid or has expired. Please request a new one from the app.</p>
          </div>
        </body>
        </html>
      `);
    }

    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
        <title>Reset Password — AutoAI</title>
        <style>
          body { background: #050509; color: white; font-family: sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; text-align: center; padding: 20px; }
          .card { max-width: 400px; width: 100%; }
          h1 { color: #345bff; font-size: 28px; margin-bottom: 8px; }
          p { color: #9ca3af; margin-bottom: 24px; font-size: 14px; }
          .deep-link { display: inline-block; background: #345bff; color: white; padding: 16px 32px; border-radius: 12px; text-decoration: none; font-weight: bold; font-size: 17px; margin-bottom: 28px; }
          .divider { display: flex; align-items: center; color: #6b7280; font-size: 12px; margin: 20px 0; }
          .divider::before, .divider::after { content: ""; flex: 1; height: 1px; background: #252838; }
          .divider span { padding: 0 12px; }
          input { width: 100%; box-sizing: border-box; background: #11131a; color: white; padding: 14px; border-radius: 10px; border: 1px solid #252838; font-size: 15px; margin-bottom: 12px; }
          button { width: 100%; background: #345bff; color: white; padding: 14px; border-radius: 10px; border: none; font-size: 16px; font-weight: bold; cursor: pointer; }
          button:disabled { background: #252838; color: #6b7280; }
          .hint { color: #6b7280; font-size: 12px; text-align: left; margin-bottom: 16px; }
          #message { font-size: 14px; margin-top: 14px; min-height: 20px; }
          #message.error { color: #ef4444; }
          #message.success { color: #10b981; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>🔑 Reset Your Password</h1>
          <p>On your phone? Open the app directly. On a computer, reset it right here instead.</p>

          <a class="deep-link" href="automotiveai://reset-password?token=${token}">Open AutoAI 🚗</a>

          <div class="divider"><span>OR RESET HERE</span></div>

          <form id="resetForm">
            <input type="password" id="newPassword" placeholder="New password" autocomplete="new-password" />
            <input type="password" id="confirmPassword" placeholder="Confirm new password" autocomplete="new-password" />
            <div class="hint">At least 10 characters. A short phrase works well.</div>
            <button type="submit" id="submitBtn">Reset Password</button>
          </form>
          <div id="message"></div>
        </div>

        <script>
          const form = document.getElementById('resetForm');
          const btn = document.getElementById('submitBtn');
          const msg = document.getElementById('message');

          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            msg.textContent = '';
            msg.className = '';

            const newPassword = document.getElementById('newPassword').value;
            const confirmPassword = document.getElementById('confirmPassword').value;

            if (newPassword !== confirmPassword) {
              msg.textContent = 'Passwords do not match.';
              msg.className = 'error';
              return;
            }

            btn.disabled = true;
            btn.textContent = 'Resetting...';

            try {
              const res = await fetch('/api/auth/reset-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: '${token}', newPassword }),
              });
              const data = await res.json();

              if (!res.ok) {
                msg.textContent = data.message || 'Something went wrong. Please try again.';
                msg.className = 'error';
                btn.disabled = false;
                btn.textContent = 'Reset Password';
                return;
              }

              msg.textContent = '✅ Password reset! You can now log in on the app with your new password.';
              msg.className = 'success';
              form.style.display = 'none';
            } catch (err) {
              msg.textContent = 'Network error. Please try again.';
              msg.className = 'error';
              btn.disabled = false;
              btn.textContent = 'Reset Password';
            }
          });
        </script>
      </body>
      </html>
    `);
  } catch (err) {
    console.error("RESET PASSWORD REDIRECT ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// CHANGE PASSWORD (logged in)
export const changePassword = async (req, res) => {
  try {
    const userId = req.user.id;
    const { currentPassword, newPassword } = req.body;

    const user = await prisma.user.findUnique({ where: { id: userId } });

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Current password is incorrect." });
    }

    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      return res.status(400).json({ message: passwordError });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    res.json({ message: "Password changed successfully!" });
  } catch (err) {
    console.error("CHANGE PASSWORD ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// VERIFY EMAIL CODE
export const verifyEmailCode = async (req, res) => {
  try {
    const { code } = req.body;
    const email = (req.body.email || "").trim();

    if (!email || !code) {
      return res.status(400).json({ message: "Email and code are required." });
    }

    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });

    if (!user) {
      return res.status(400).json({ message: "Invalid code." });
    }

    if (user.emailVerified) {
      return res.status(400).json({ message: "Email already verified!" });
    }

    if (
      !user.verificationToken ||
      user.verificationToken !== code ||
      !user.verificationCodeExpiry ||
      user.verificationCodeExpiry < new Date()
    ) {
      return res.status(400).json({ message: "Invalid or expired code. Please request a new one." });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        verificationToken: null,
        verificationCodeExpiry: null,
      },
    });

    const jwtToken = signToken(user);

    res.json({
      message: "Email verified!",
      token: jwtToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        profilePhoto: user.profilePhoto,
        repPoints: user.repPoints,
        isAdmin: user.isAdmin,
        location: user.location,
        isVerified: user.isVerified,
        isCertified: user.isCertified,
        isBanned: user.isBanned,
        hasCompletedOnboarding: user.hasCompletedOnboarding,
        referralCode: user.referralCode,
      },
    });
  } catch (err) {
    console.error("VERIFY EMAIL CODE ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};
      
// RESEND VERIFICATION EMAIL
export const resendVerification = async (req, res) => {
  try {
    const email = (req.body.email || "").trim();

    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });
    if (!user) {
      return res.json({ message: "If that email exists, a verification link has been sent." });
    }

    if (user.emailVerified) {
      return res.status(400).json({ message: "Email already verified!" });
    }

    const verificationCode = crypto.randomInt(100000, 999999).toString();
    const verificationCodeExpiry = new Date(Date.now() + 1000 * 60 * 15);

    await prisma.user.update({
      where: { id: user.id },
      data: { verificationToken: verificationCode, verificationCodeExpiry },
    });

    const { error } = await resend.emails.send({
      to: email,
      from: FROM_EMAIL,
      subject: "Your AutoAI Verification Code 🚗",
      html: `
        <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; background: #050509; color: white; padding: 32px; border-radius: 16px;">
          <h2 style="color: #345bff;">AutoAI™</h2>
          <p>Here's your new verification code. Enter it in the app to activate your account:</p>
          <div style="background: #111; border: 2px solid #345bff; border-radius: 12px; padding: 20px; text-align: center; margin: 20px 0;">
            <span style="font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #345bff;">${verificationCode}</span>
          </div>
          <p style="color: #6b7280; font-size: 13px;">This code expires in 15 minutes. If you didn't create an account, ignore this email.</p>
        </div>
      `,
    });
    if (error) throw error;

    res.json({ message: "Verification email sent!" });
  } catch (err) {
    console.error("RESEND VERIFICATION ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};