// PASSKEYS
//
// Sign in with a passkey (Face ID, Touch ID, Windows Hello, a phone or a
// security key) instead of a password. Staff add passkeys while signed in;
// signing in with one starts the same session a password login would.
// Passwords keep working, so a lost device never locks anyone out.
const express = require("express");
const crypto = require("crypto");
const rateLimit = require("express-rate-limit");
const {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} = require("@simplewebauthn/server");
const { isoBase64URL, isoUint8Array } = require("@simplewebauthn/server/helpers");
const { authenticateUser } = require("../middleware/auth");
const { getDb, userDb } = require("../db-helpers");
const { sessionResponse, ALLOWED_ORIGINS } = require("../utils/session-cookie");

const router = express.Router();

const IS_PRODUCTION = process.env.NODE_ENV === "production";
// The passkey belongs to the site domain, so it works on gudinocustom.com,
// www.gudinocustom.com and in the iOS app (through apple-app-site-association)
const RP_ID = process.env.PASSKEY_RP_ID || (IS_PRODUCTION ? "gudinocustom.com" : "localhost");
const RP_NAME = "Gudino Custom Woodworking";
const EXPECTED_ORIGINS = ALLOWED_ORIGINS.filter((origin) => !origin.includes("://api."));
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const SESSION_HOURS = 8;

const passkeyLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: "Too many passkey attempts, please try again after 15 minutes" },
  standardHeaders: true,
  legacyHeaders: false,
  validate: { trustProxy: false },
});

// Challenges live for a few minutes and are used once
const challenges = new Map();

function storeChallenge(data) {
  const now = Date.now();
  for (const [id, entry] of challenges) {
    if (entry.expires < now) challenges.delete(id);
  }
  const id = crypto.randomBytes(16).toString("hex");
  challenges.set(id, { ...data, expires: now + CHALLENGE_TTL_MS });
  return id;
}

function takeChallenge(id, type) {
  const entry = challenges.get(id);
  challenges.delete(id);
  if (!entry || entry.type !== type || entry.expires < Date.now()) return null;
  return entry;
}

async function withDb(operation) {
  const db = await getDb();
  try {
    return await operation(db);
  } finally {
    await db.close();
  }
}

// POST /api/auth/passkey/register/options - Start adding a passkey to my account
router.post("/register/options", authenticateUser, async (req, res) => {
  try {
    await withDb(async (db) => {
      const existing = await db.all(`SELECT credential_id, transports FROM passkeys WHERE user_id = ?`, [req.user.id]);
      const options = await generateRegistrationOptions({
        rpName: RP_NAME,
        rpID: RP_ID,
        userName: req.user.username,
        userDisplayName: req.user.full_name || req.user.username,
        userID: isoUint8Array.fromUTF8String(String(req.user.id)),
        attestationType: "none",
        excludeCredentials: existing.map((p) => ({
          id: p.credential_id,
          transports: p.transports ? JSON.parse(p.transports) : undefined,
        })),
        authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
      });
      const challengeId = storeChallenge({ type: "register", challenge: options.challenge, userId: req.user.id });
      res.json({ challengeId, options });
    });
  } catch (error) {
    console.error("Passkey register options error:", error);
    res.status(500).json({ error: "Could not start adding a passkey" });
  }
});

// POST /api/auth/passkey/register/verify - Save the new passkey
router.post("/register/verify", authenticateUser, async (req, res) => {
  const { challengeId, response, name } = req.body || {};
  const pending = takeChallenge(challengeId, "register");
  if (!pending || pending.userId !== req.user.id) {
    return res.status(400).json({ error: "This passkey request expired. Please try again." });
  }

  try {
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin: EXPECTED_ORIGINS,
      expectedRPID: RP_ID,
      requireUserVerification: false,
    });
    if (!verification.verified || !verification.registrationInfo) {
      return res.status(400).json({ error: "The passkey could not be verified" });
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    await withDb(async (db) => {
      await db.run(
        `INSERT INTO passkeys (user_id, credential_id, public_key, counter, transports, device_type, backed_up, name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          req.user.id,
          credential.id,
          isoBase64URL.fromBuffer(credential.publicKey),
          credential.counter,
          JSON.stringify(credential.transports || response?.response?.transports || []),
          credentialDeviceType,
          credentialBackedUp ? 1 : 0,
          String(name || "Passkey").slice(0, 60),
        ]
      );
    });
    await userDb.logActivity({
      userId: req.user.id,
      userName: req.user.full_name || req.user.username,
      action: "passkey_added",
      details: "Added a passkey",
    });
    res.json({ success: true, message: "Passkey added" });
  } catch (error) {
    console.error("Passkey register verify error:", error.message);
    res.status(400).json({ error: "The passkey could not be verified" });
  }
});

// GET /api/auth/passkey - My passkeys
router.get("/", authenticateUser, async (req, res) => {
  try {
    await withDb(async (db) => {
      const passkeys = await db.all(
        `SELECT id, name, device_type, backed_up, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at DESC`,
        [req.user.id]
      );
      res.json({ success: true, passkeys });
    });
  } catch (error) {
    console.error("Passkey list error:", error);
    res.status(500).json({ error: "Could not load passkeys" });
  }
});

// DELETE /api/auth/passkey/:id - Remove one of my passkeys
router.delete("/:id", authenticateUser, async (req, res) => {
  try {
    await withDb(async (db) => {
      const result = await db.run(`DELETE FROM passkeys WHERE id = ? AND user_id = ?`, [req.params.id, req.user.id]);
      if (!result.changes) return res.status(404).json({ error: "Passkey not found" });
      await userDb.logActivity({
        userId: req.user.id,
        userName: req.user.full_name || req.user.username,
        action: "passkey_removed",
        details: "Removed a passkey",
      });
      res.json({ success: true, message: "Passkey removed" });
    });
  } catch (error) {
    console.error("Passkey delete error:", error);
    res.status(500).json({ error: "Could not remove the passkey" });
  }
});

// POST /api/auth/passkey/login/options - Start signing in with a passkey
router.post("/login/options", passkeyLoginLimiter, async (req, res) => {
  try {
    const options = await generateAuthenticationOptions({ rpID: RP_ID, userVerification: "preferred" });
    const challengeId = storeChallenge({ type: "login", challenge: options.challenge });
    res.json({ challengeId, options });
  } catch (error) {
    console.error("Passkey login options error:", error);
    res.status(500).json({ error: "Could not start passkey sign in" });
  }
});

// POST /api/auth/passkey/login/verify - Finish signing in; starts a normal session
router.post("/login/verify", passkeyLoginLimiter, async (req, res) => {
  const { challengeId, response, deviceId, deviceType } = req.body || {};
  const pending = takeChallenge(challengeId, "login");
  const failed = () => res.status(401).json({ error: "Passkey sign in failed" });
  if (!pending || !response?.id) return failed();

  try {
    await withDb(async (db) => {
      const passkey = await db.get(
        `SELECT p.*, u.username, u.email, u.role, u.full_name, u.is_active, u.must_change_password, u.account_locked_until
         FROM passkeys p JOIN users u ON u.id = p.user_id WHERE p.credential_id = ?`,
        [response.id]
      );
      if (!passkey || !passkey.is_active) return failed();
      if (passkey.account_locked_until && new Date(passkey.account_locked_until) > new Date()) {
        return res.status(423).json({ error: "This account is locked. Try again later." });
      }

      const verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: pending.challenge,
        expectedOrigin: EXPECTED_ORIGINS,
        expectedRPID: RP_ID,
        credential: {
          id: passkey.credential_id,
          publicKey: isoBase64URL.toBuffer(passkey.public_key),
          counter: passkey.counter,
          transports: passkey.transports ? JSON.parse(passkey.transports) : undefined,
        },
        requireUserVerification: false,
      });
      if (!verification.verified) return failed();

      const ipAddress = req.ip;
      const userAgent = req.headers["user-agent"];
      const token = crypto.randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
      await db.run(
        `UPDATE passkeys SET counter = ?, last_used_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [verification.authenticationInfo.newCounter, passkey.id]
      );
      await db.run(
        `INSERT INTO user_sessions (user_id, token, expires_at, ip_address, user_agent, last_activity)
         VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [passkey.user_id, token, expiresAt.toISOString(), ipAddress, userAgent]
      );
      await db.run(`UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?`, [passkey.user_id]);
      await db.run(
        `INSERT INTO activity_logs (user_id, user_name, action, details, ip_address, user_agent)
         VALUES (?, ?, 'login_success', 'Signed in with a passkey', ?, ?)`,
        [passkey.user_id, passkey.full_name || passkey.username, ipAddress, userAgent]
      );

      // The iOS app keeps a refresh token, like a password login
      const refreshToken = deviceId && deviceType
        ? await userDb.createRefreshToken(passkey.user_id, deviceId, deviceType, ipAddress, userAgent)
        : null;

      sessionResponse(req, res, token, {
        refreshToken,
        user: {
          id: passkey.user_id,
          username: passkey.username,
          email: passkey.email,
          role: passkey.role,
          full_name: passkey.full_name,
          must_change_password: passkey.must_change_password,
        },
        message: `Welcome, ${passkey.full_name || passkey.username}!`,
      });
    });
  } catch (error) {
    console.error("Passkey login verify error:", error.message);
    failed();
  }
});

module.exports = router;
