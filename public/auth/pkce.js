const SESSION_KEY = "dna.pkce.session.v1";
const PENDING_KEY = "dna.pkce.pending.v1";

function parseJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function base64UrlEncode(bytes) {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function stringToBytes(value) {
  return new TextEncoder().encode(value);
}

function randomString(size = 64) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const random = new Uint8Array(size);
  crypto.getRandomValues(random);
  return Array.from(random, (item) => alphabet[item % alphabet.length]).join("");
}

async function sha256Base64Url(value) {
  const digest = await crypto.subtle.digest("SHA-256", stringToBytes(value));
  return base64UrlEncode(new Uint8Array(digest));
}

function loadStorage(key) {
  return parseJson(window.sessionStorage.getItem(key) || "", null);
}

function saveStorage(key, value) {
  window.sessionStorage.setItem(key, JSON.stringify(value));
}

function removeStorage(key) {
  window.sessionStorage.removeItem(key);
}

function decodeJwtClaims(token) {
  const payload = String(token || "").split(".")[1];
  if (!payload) return null;
  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4));
    return parseJson(decoded, null);
  } catch {
    return null;
  }
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function normalizeNextPath(nextPath, fallback = "/dashboard/") {
  const candidate = String(nextPath || "").trim();
  if (!candidate.startsWith("/") || candidate.startsWith("//")) {
    return fallback;
  }
  return candidate;
}

function tokenExpiry(session) {
  if (!session || typeof session.expiresAt !== "number") return 0;
  return session.expiresAt;
}

function hasUsableToken(session, thresholdSeconds = 45) {
  return Boolean(session?.accessToken) && tokenExpiry(session) > nowSeconds() + thresholdSeconds;
}

async function exchangeToken(config, formData) {
  const response = await fetch(config.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(formData).toString(),
  });

  if (!response.ok) {
    const payload = await response.text();
    throw new Error(`Token endpoint failed (${response.status}): ${payload}`);
  }

  const tokenSet = await response.json();
  const expiresIn = Number(tokenSet.expires_in || 0);
  const expiresAt = nowSeconds() + Math.max(0, expiresIn);

  return {
    accessToken: tokenSet.access_token || null,
    refreshToken: tokenSet.refresh_token || null,
    idToken: tokenSet.id_token || null,
    tokenType: tokenSet.token_type || "Bearer",
    scope: tokenSet.scope || config.scope,
    expiresAt,
    issuedAt: nowSeconds(),
    claims: decodeJwtClaims(tokenSet.access_token || ""),
  };
}

export async function loadAuthConfig() {
  const response = await fetch("/api/auth/config", { headers: { "Cache-Control": "no-store" } });
  if (!response.ok) {
    throw new Error(`Could not load auth config (${response.status})`);
  }
  return response.json();
}

export function readNextPathFromUrl(fallback = "/dashboard/") {
  const next = new URLSearchParams(window.location.search).get("next");
  return normalizeNextPath(next, fallback);
}

export function getStoredSession() {
  return loadStorage(SESSION_KEY);
}

export function clearAuthSession() {
  removeStorage(SESSION_KEY);
  removeStorage(PENDING_KEY);
}

export function getUserIdentity(session = getStoredSession()) {
  const claims = session?.claims || decodeJwtClaims(session?.accessToken || "");
  if (!claims || typeof claims !== "object") return null;

  const realmRoles = Array.isArray(claims?.realm_access?.roles)
    ? claims.realm_access.roles.map((role) => String(role).trim()).filter(Boolean)
    : [];
  const resourceRoles = Object.values(claims?.resource_access || {})
    .flatMap((entry) => (Array.isArray(entry?.roles) ? entry.roles : []))
    .map((role) => String(role).trim())
    .filter(Boolean);

  return {
    subject: claims.sub || null,
    username: claims.preferred_username || null,
    email: claims.email || null,
    roles: [...new Set([...realmRoles, ...resourceRoles])],
    expiresAt: tokenExpiry(session),
  };
}

export async function beginPkceLogin(config, options = {}) {
  const nextPath = normalizeNextPath(options.nextPath, "/dashboard/");
  const redirectUri = options.redirectUri || `${window.location.origin}/login/`;
  const state = randomString(64);
  const codeVerifier = randomString(96);
  const codeChallenge = await sha256Base64Url(codeVerifier);

  saveStorage(PENDING_KEY, {
    state,
    codeVerifier,
    redirectUri,
    nextPath,
    createdAt: nowSeconds(),
  });

  const authorizeUrl = new URL(config.authorizationEndpoint);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", config.clientId);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("scope", config.scope || "openid profile email");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("code_challenge", codeChallenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  window.location.assign(authorizeUrl.toString());
}

export async function completePkceLogin(config, options = {}) {
  const query = new URLSearchParams(window.location.search);
  const code = query.get("code");
  const state = query.get("state");
  const error = query.get("error");
  if (error) {
    const description = query.get("error_description") || "Authorization failed";
    throw new Error(`${error}: ${description}`);
  }

  if (!code || !state) {
    return { handled: false, session: getStoredSession(), nextPath: null };
  }

  const pending = loadStorage(PENDING_KEY);
  if (!pending || pending.state !== state || !pending.codeVerifier) {
    throw new Error("Invalid PKCE state");
  }

  const redirectUri = options.redirectUri || pending.redirectUri || `${window.location.origin}/login/`;
  const session = await exchangeToken(config, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: config.clientId,
    code_verifier: pending.codeVerifier,
  });

  saveStorage(SESSION_KEY, session);
  removeStorage(PENDING_KEY);

  const cleanUrl = `${window.location.origin}${window.location.pathname}`;
  window.history.replaceState({}, window.document.title, cleanUrl);

  return {
    handled: true,
    session,
    nextPath: normalizeNextPath(pending.nextPath, "/dashboard/"),
  };
}

export async function refreshSession(config, session = getStoredSession()) {
  if (!session?.refreshToken) {
    throw new Error("No refresh token available");
  }

  const refreshed = await exchangeToken(config, {
    grant_type: "refresh_token",
    refresh_token: session.refreshToken,
    client_id: config.clientId,
  });

  const merged = {
    ...session,
    ...refreshed,
    refreshToken: refreshed.refreshToken || session.refreshToken,
  };
  saveStorage(SESSION_KEY, merged);
  return merged;
}

export async function ensureActiveSession(config) {
  const session = getStoredSession();
  if (!session) return null;

  if (hasUsableToken(session)) {
    return session;
  }

  try {
    return await refreshSession(config, session);
  } catch {
    clearAuthSession();
    return null;
  }
}

export async function getValidAccessToken(config) {
  const session = await ensureActiveSession(config);
  if (!session?.accessToken) return null;
  return session.accessToken;
}

export async function runLogout(config, options = {}) {
  const session = getStoredSession();
  clearAuthSession();

  const postLogoutRedirectUri = `${window.location.origin}${normalizeNextPath(options.postLogoutPath, "/login/")}`;
  if (config?.enabled && config?.endSessionEndpoint) {
    const endSessionUrl = new URL(config.endSessionEndpoint);
    endSessionUrl.searchParams.set("client_id", config.clientId);
    endSessionUrl.searchParams.set("post_logout_redirect_uri", postLogoutRedirectUri);
    if (session?.idToken) {
      endSessionUrl.searchParams.set("id_token_hint", session.idToken);
    }
    window.location.assign(endSessionUrl.toString());
    return;
  }

  window.location.assign(postLogoutRedirectUri);
}
