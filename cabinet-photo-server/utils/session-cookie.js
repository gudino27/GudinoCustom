// SESSION COOKIE
//
// The website keeps its login in an HttpOnly cookie, so page scripts (and any
// injected script) can never read the token. The iOS app still sends its token
// in the Authorization header.
//
// SameSite=Strict keeps other sites from sending the cookie. Changes made with
// the cookie must also come from one of our own origins (checked in
// middleware/auth.js), which covers other subdomains of gudinocustom.com.

const IS_SECURE = process.env.NODE_ENV === "production";

// __Host- makes the browser require Secure, Path=/ and no Domain
const COOKIE_NAME = IS_SECURE ? "__Host-gc_session" : "gc_session";
const MAX_AGE_SECONDS = 8 * 60 * 60; // matches the session length in db-helpers

// Sites allowed to call the API from a browser; also used for CORS
const ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:3001",
  "https://gudinocustom.com",
  "https://www.gudinocustom.com",
  "https://api.gudinocustom.com",
];

function readSessionCookie(req) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === COOKIE_NAME) return value.join("=") || null;
  }
  return null;
}

function writeCookie(res, value, maxAge) {
  res.append(
    "Set-Cookie",
    `${COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${IS_SECURE ? "; Secure" : ""}`
  );
}

function setSessionCookie(res, token) {
  writeCookie(res, token, MAX_AGE_SECONDS);
}

function clearSessionCookie(res) {
  writeCookie(res, "", 0);
}

// The website asks for a cookie session; the iOS app doesn't
function wantsCookieSession(req) {
  return req.body?.useCookie === true;
}

// Sends the new session to the client: in the cookie for the website, in the body for the app
function sessionResponse(req, res, token, body) {
  if (wantsCookieSession(req)) {
    setSessionCookie(res, token);
    return res.json({ ...body, token: null, cookieSession: true });
  }
  return res.json({ ...body, token });
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  return !!origin && ALLOWED_ORIGINS.includes(origin);
}

module.exports = {
  ALLOWED_ORIGINS,
  readSessionCookie,
  setSessionCookie,
  clearSessionCookie,
  wantsCookieSession,
  sessionResponse,
  isAllowedOrigin,
};
