
import {
  createPasswordHash,
  verifyPassword,
  createSessionToken,
  hashSessionToken,
  createSessionCookie,
  clearSessionCookie,
  getSessionToken,
  SESSION_TTL_SECONDS
} from "./security.js";

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_BLOCK_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const MAX_REQUEST_BYTES = 16 * 1024;

function jsonResponse(data, status = 200, extraHeaders = {}) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders
  });

  return new Response(JSON.stringify(data), {
    status,
    headers
  });
}

function errorResponse(code, message, status) {
  return jsonResponse(
    { error: { code, message } },
    status
  );
}

function methodNotAllowed() {
  return errorResponse(
    "METHOD_NOT_ALLOWED",
    "Method not allowed.",
    405
  );
}

function isSameOrigin(request) {
  const origin = request.headers.get("Origin");

  if (!origin) {
    return false;
  }

  try {
    return origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function isJsonRequest(request) {
  const contentType = request.headers.get("Content-Type") || "";

  return /^application\/json(?:\s*;|$)/i.test(contentType);
}

async function readJsonBody(request) {
  const contentLength = Number(
    request.headers.get("Content-Length") || 0
  );

  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_REQUEST_BYTES
  ) {
    return null;
  }

  if (!request.body) {
    return null;
  }

  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      totalBytes += value.byteLength;

      if (totalBytes > MAX_REQUEST_BYTES) {
        await reader.cancel();
        return null;
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bodyBytes = new Uint8Array(totalBytes);
  let offset = 0;

  for (const chunk of chunks) {
    bodyBytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const value = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bodyBytes)
    );

    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      return null;
    }

    return value;
  } catch {
    return null;
  }
}

function isValidPassword(password) {
  if (typeof password !== "string") {
    return false;
  }

  const byteLength = new TextEncoder().encode(password).length;

  return password.length >= 12 && byteLength <= 512;
}

function getClientAddress(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

async function getRateLimitIdentifier(request, scope) {
  const value = `${scope}:${getClientAddress(request)}`;
  return await hashSessionToken(value);
}

async function consumeRateLimit(env, request, scope) {
  const identifierHash = await getRateLimitIdentifier(
    request,
    scope
  );

  const now = Date.now();

  await env.DB.prepare(`
    INSERT INTO auth_rate_limits (
      identifier_hash,
      attempts,
      window_started_at,
      blocked_until,
      updated_at
    )
    VALUES (?1, 1, ?2, 0, ?2)
    ON CONFLICT(identifier_hash) DO UPDATE SET
      attempts = CASE
        WHEN auth_rate_limits.window_started_at <= ?2 - ?3
        THEN 1
        ELSE auth_rate_limits.attempts + 1
      END,
      window_started_at = CASE
        WHEN auth_rate_limits.window_started_at <= ?2 - ?3
        THEN ?2
        ELSE auth_rate_limits.window_started_at
      END,
      blocked_until = CASE
        WHEN auth_rate_limits.blocked_until > ?2
        THEN auth_rate_limits.blocked_until
        WHEN (
          CASE
            WHEN auth_rate_limits.window_started_at <= ?2 - ?3
            THEN 1
            ELSE auth_rate_limits.attempts + 1
          END
        ) > ?4
        THEN ?2 + ?5
        ELSE 0
      END,
      updated_at = ?2
  `).bind(
    identifierHash,
    now,
    RATE_LIMIT_WINDOW_MS,
    RATE_LIMIT_MAX_ATTEMPTS,
    RATE_LIMIT_BLOCK_MS
  ).run();

  const record = await env.DB.prepare(`
    SELECT blocked_until
    FROM auth_rate_limits
    WHERE identifier_hash = ?1
  `).bind(identifierHash).first();

  return Boolean(record && record.blocked_until > now);
}

async function resetRateLimit(env, request, scope) {
  const identifierHash = await getRateLimitIdentifier(
    request,
    scope
  );

  await env.DB.prepare(`
    DELETE FROM auth_rate_limits
    WHERE identifier_hash = ?1
  `).bind(identifierHash).run();
}

async function isValidBootstrapSecret(provided, expected) {
  if (
    typeof provided !== "string" ||
    typeof expected !== "string" ||
    expected.length < 32 ||
    expected.length > 256 ||
    provided.length !== expected.length
  ) {
    return false;
  }

  const encoder = new TextEncoder();

  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected))
  ]);

  const a = new Uint8Array(providedHash);
  const b = new Uint8Array(expectedHash);

  let difference = 0;

  for (let i = 0; i < a.length; i++) {
    difference |= a[i] ^ b[i];
  }

  return difference === 0;
}

async function getAccountState(env) {
  return await env.DB.prepare(`
    SELECT
      (SELECT COUNT(*) FROM users) AS users_count,
      (SELECT COUNT(*) FROM setup_state) AS setup_count
  `).first();
}

async function createSession(env, userId) {
  const token = createSessionToken();
  const tokenHash = await hashSessionToken(token);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;

  await env.DB.prepare(`
    INSERT INTO sessions (
      id,
      user_id,
      token_hash,
      expires_at,
      created_at
    )
    VALUES (?1, ?2, ?3, ?4, ?5)
  `).bind(
    crypto.randomUUID(),
    userId,
    tokenHash,
    expiresAt,
    now
  ).run();

  return {
    token,
    expiresAt
  };
}

async function handleStatus(env, request) {
  if (request.method !== "GET") {
    return methodNotAllowed();
  }

  const state = await getAccountState(env);

  if (!state) {
    return errorResponse(
      "DATABASE_ERROR",
      "Unable to check account setup.",
      503
    );
  }

  if (
    state.users_count !== state.setup_count ||
    state.users_count > 1 ||
    state.setup_count > 1
  ) {
    return errorResponse(
      "SETUP_STATE_INVALID",
      "Account setup is inconsistent. Setup is locked.",
      503
    );
  }

  return jsonResponse({
    setupRequired: state.users_count === 0
  });
}

async function handleSetup(request, env) {
  if (request.method !== "POST") {
    return methodNotAllowed();
  }

  if (!isSameOrigin(request)) {
    return errorResponse(
      "INVALID_ORIGIN",
      "Request origin is not allowed.",
      403
    );
  }

  if (!isJsonRequest(request)) {
    return errorResponse(
      "UNSUPPORTED_MEDIA_TYPE",
      "Send a JSON request.",
      415
    );
  }

  if (!env.BOOTSTRAP_SECRET) {
    return errorResponse(
      "SETUP_UNAVAILABLE",
      "Private account setup is not configured.",
      503
    );
  }

  if (await consumeRateLimit(env, request, "setup")) {
    return errorResponse(
      "RATE_LIMITED",
      "Too many setup attempts. Try again later.",
      429
    );
  }

  const providedSecret = request.headers.get(
    "X-Jarvis-Bootstrap-Secret"
  );

  if (
    !(await isValidBootstrapSecret(
      providedSecret,
      env.BOOTSTRAP_SECRET
    ))
  ) {
    return errorResponse(
      "SETUP_UNAUTHORIZED",
      "Private setup authorization failed.",
      403
    );
  }

  const state = await getAccountState(env);

  if (!state) {
    return errorResponse(
      "DATABASE_ERROR",
      "Unable to check account setup.",
      503
    );
  }

    if (
    state.users_count !== state.setup_count ||
    state.users_count > 1 ||
    state.setup_count > 1
  ) {
    return errorResponse(
      "SETUP_STATE_INVALID",
      "Account setup is inconsistent. Setup is locked.",
      503
    );
  }

  if (state.users_count === 1 && state.setup_count === 1) {
    return errorResponse(
      "SETUP_ALREADY_COMPLETED",
      "The account has already been configured.",
      409
    );
  }

  const body = await readJsonBody(request);

  if (!body || !isValidPassword(body.password)) {
    return errorResponse(
      "INVALID_PASSWORD",
      "Password must be at least 12 characters and no more than 512 UTF-8 bytes.",
      400
    );
  }

  const passwordHash = await createPasswordHash(body.password);
  const now = Date.now();

  const token = createSessionToken();
  const tokenHash = await hashSessionToken(token);
  const sessionId = crypto.randomUUID();
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;

  try {
    await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO users (
          id,
          password_hash,
          created_at,
          updated_at
        )
        VALUES (1, ?1, ?2, ?2)
      `).bind(passwordHash, now),

      env.DB.prepare(`
        INSERT INTO setup_state (
          id,
          user_id,
          completed_at
        )
        VALUES (1, 1, ?1)
      `).bind(now),

      env.DB.prepare(`
        INSERT INTO sessions (
          id,
          user_id,
          token_hash,
          expires_at,
          created_at
        )
        VALUES (?1, 1, ?2, ?3, ?4)
      `).bind(sessionId, tokenHash, expiresAt, now)
    ]);
  } catch {
    const latestState = await getAccountState(env);

    if (
      latestState &&
      latestState.users_count > 0
    ) {
      return errorResponse(
        "SETUP_ALREADY_COMPLETED",
        "The account has already been configured.",
        409
      );
    }

    return errorResponse(
      "SETUP_FAILED",
      "Account setup could not be completed.",
      500
    );
  }

  await resetRateLimit(env, request, "setup");

  return jsonResponse(
    {
      success: true,
      user: { id: 1 },
      expiresAt
    },
    201,
    {
      "Set-Cookie": createSessionCookie(token)
    }
  );
}

async function handleLogin(request, env) {
  if (request.method !== "POST") {
    return methodNotAllowed();
  }

  if (!isSameOrigin(request)) {
    return errorResponse(
      "INVALID_ORIGIN",
      "Request origin is not allowed.",
      403
    );
  }

  if (!isJsonRequest(request)) {
    return errorResponse(
      "UNSUPPORTED_MEDIA_TYPE",
      "Send a JSON request.",
      415
    );
  }

  if (await consumeRateLimit(env, request, "login")) {
    return errorResponse(
      "RATE_LIMITED",
      "Too many login attempts. Try again later.",
      429
    );
  }

  const body = await readJsonBody(request);

  if (
    !body ||
    typeof body.password !== "string" ||
    body.password.length === 0 ||
    new TextEncoder().encode(body.password).length > 512
  ) {
    return errorResponse(
      "INVALID_REQUEST",
      "A valid password is required.",
      400
    );
  }

  const user = await env.DB.prepare(`
    SELECT id, password_hash
    FROM users
    WHERE id = 1
  `).first();

  if (
    !user ||
    !(await verifyPassword(body.password, user.password_hash))
  ) {
    return errorResponse(
      "INVALID_CREDENTIALS",
      "Invalid password.",
      401
    );
  }

  const session = await createSession(env, user.id);

  await resetRateLimit(env, request, "login");

  return jsonResponse(
    {
      success: true,
      user: { id: user.id },
      expiresAt: session.expiresAt
    },
    200,
    {
      "Set-Cookie": createSessionCookie(session.token)
    }
  );
}

async function handleLogout(request, env) {
  if (request.method !== "POST") {
    return methodNotAllowed();
  }

  if (!isSameOrigin(request)) {
    return errorResponse(
      "INVALID_ORIGIN",
      "Request origin is not allowed.",
      403
    );
  }

  const token = getSessionToken(request);

  if (token) {
    const tokenHash = await hashSessionToken(token);

    await env.DB.prepare(`
      DELETE FROM sessions
      WHERE token_hash = ?1
    `).bind(tokenHash).run();
  }

  return jsonResponse(
    { success: true },
    200,
    { "Set-Cookie": clearSessionCookie() }
  );
}

export async function authenticateRequest(request, env) {
  const token = getSessionToken(request);

  if (!token) {
    return null;
  }

  const tokenHash = await hashSessionToken(token);
  const now = Date.now();

  const session = await env.DB.prepare(`
    SELECT users.id
    FROM sessions
    INNER JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ?1
      AND sessions.expires_at > ?2
    LIMIT 1
  `).bind(tokenHash, now).first();

  return session ? { id: session.id } : null;
}

async function handleMe(request, env) {
  if (request.method !== "GET") {
    return methodNotAllowed();
  }

  const user = await authenticateRequest(request, env);

  if (!user) {
    return errorResponse(
      "UNAUTHENTICATED",
      "A valid login session is required.",
      401
    );
  }

  return jsonResponse({
    authenticated: true,
    user
  });
}

export async function handleAuthRequest(request, env) {
  const path = new URL(request.url).pathname;

  if (!path.startsWith("/auth/")) {
    return null;
  }

  if (!env.DB) {
    return errorResponse(
      "DATABASE_UNAVAILABLE",
      "Authentication database is unavailable.",
      503
    );
  }

  try {
    switch (path) {
      case "/auth/status":
        return await handleStatus(env, request);

      case "/auth/setup":
        return await handleSetup(request, env);

      case "/auth/login":
        return await handleLogin(request, env);

      case "/auth/logout":
        return await handleLogout(request, env);

      case "/auth/me":
        return await handleMe(request, env);

      default:
        return errorResponse(
          "NOT_FOUND",
          "Authentication endpoint not found.",
          404
        );
    }
  } catch {
    return errorResponse(
      "INTERNAL_ERROR",
      "An authentication error occurred.",
      500
    );
  }
}
