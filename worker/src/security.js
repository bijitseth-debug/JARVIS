const PASSWORD_HASH_ALGORITHM = "PBKDF2";
const PASSWORD_HASH_ITERATIONS = 600_000;
const PASSWORD_HASH_LENGTH = 256;
const PASSWORD_HASH_SALT_LENGTH = 16;

export const SESSION_COOKIE_NAME = "__Host-jarvis_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

function bytesToBase64Url(bytes) {
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlToBytes(value) {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  ) {
    throw new Error("Invalid encoded value.");
  }

  const base64 = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);

  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function constantTimeEqual(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) {
    return false;
  }

  if (a.length !== b.length) {
    return false;
  }

  let difference = 0;

  for (let i = 0; i < a.length; i++) {
    difference |= a[i] ^ b[i];
  }

  return difference === 0;
}

async function derivePasswordKey(password, salt, iterations) {
  const passwordBytes = new TextEncoder().encode(password);

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    passwordBytes,
    PASSWORD_HASH_ALGORITHM,
    false,
    ["deriveBits"]
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: PASSWORD_HASH_ALGORITHM,
      hash: "SHA-256",
      salt,
      iterations
    },
    keyMaterial,
    PASSWORD_HASH_LENGTH
  );

  return new Uint8Array(derivedBits);
}

export async function createPasswordHash(password) {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("A password is required.");
  }

  const salt = crypto.getRandomValues(
    new Uint8Array(PASSWORD_HASH_SALT_LENGTH)
  );

  const derivedKey = await derivePasswordKey(
    password,
    salt,
    PASSWORD_HASH_ITERATIONS
  );

  return [
    "pbkdf2-sha256",
    PASSWORD_HASH_ITERATIONS,
    bytesToBase64Url(salt),
    bytesToBase64Url(derivedKey)
  ].join("$");
}

export async function verifyPassword(password, storedHash) {
  if (
    typeof password !== "string" ||
    typeof storedHash !== "string"
  ) {
    return false;
  }

  try {
    const parts = storedHash.split("$");

    if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") {
      return false;
    }

    const iterations = Number(parts[1]);

    if (
      !Number.isInteger(iterations) ||
      iterations < 100_000 ||
      iterations > 1_000_000
    ) {
      return false;
    }

    const salt = base64UrlToBytes(parts[2]);
    const expectedHash = base64UrlToBytes(parts[3]);

    if (
      salt.length !== PASSWORD_HASH_SALT_LENGTH ||
      expectedHash.length !== PASSWORD_HASH_LENGTH / 8
    ) {
      return false;
    }

    const actualHash = await derivePasswordKey(
      password,
      salt,
      iterations
    );

    return constantTimeEqual(actualHash, expectedHash);
  } catch {
    return false;
  }
}

export function createSessionToken() {
  const randomBytes = crypto.getRandomValues(new Uint8Array(32));
  return bytesToBase64Url(randomBytes);
}

export async function hashSessionToken(token) {
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("A session token is required.");
  }

  const tokenBytes = new TextEncoder().encode(token);

  const digest = await crypto.subtle.digest(
    "SHA-256",
    tokenBytes
  );

  return bytesToBase64Url(new Uint8Array(digest));
}

export function createSessionCookie(token, maxAge = SESSION_TTL_SECONDS) {
  if (
    typeof token !== "string" ||
    !/^[A-Za-z0-9_-]{40,50}$/.test(token)
  ) {
    throw new Error("Invalid session token.");
  }

  if (!Number.isInteger(maxAge) || maxAge < 0) {
    throw new Error("Invalid cookie lifetime.");
  }

  return [
    `${SESSION_COOKIE_NAME}=${token}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
    `Max-Age=${maxAge}`
  ].join("; ");
}

export function clearSessionCookie() {
  return [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
    "Max-Age=0"
  ].join("; ");
}

export function getSessionToken(request) {
  const cookieHeader = request.headers.get("Cookie");

  if (!cookieHeader) {
    return null;
  }

  const cookies = cookieHeader.split(";");

  for (const cookie of cookies) {
    const separatorIndex = cookie.indexOf("=");

    if (separatorIndex === -1) {
      continue;
    }

    const name = cookie.slice(0, separatorIndex).trim();
    const value = cookie.slice(separatorIndex + 1).trim();

    if (name === SESSION_COOKIE_NAME) {
      return /^[A-Za-z0-9_-]{40,50}$/.test(value)
        ? value
        : null;
    }
  }

  return null;
}

