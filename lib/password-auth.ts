import "server-only";

import { scrypt, timingSafeEqual } from "node:crypto";
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256 as sha256Hash } from "@noble/hashes/sha2.js";
import { env } from "cloudflare:workers";
import { cookies } from "next/headers";
import { DEFAULT_HOME_SCHOOL, parseSchool, type School } from "./home-school";

export const SESSION_COOKIE = "course_compass_session";
const SCRYPT_VERSION = "scrypt-v1$";
const SCRYPT_OPTIONS = { N: 2 ** 14, r: 8, p: 5, maxmem: 32 * 1024 * 1024 };
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
const UNKNOWN_USER_SALT = new Uint8Array(16);

export type PasswordUser = { id: string; email: string; displayName: string; homeSchool: School };

function getDatabase() {
  if (!env.DB) throw new Error("D1 尚未連線");
  return env.DB;
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(value: string) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function derivePassword(password: string, salt: Uint8Array) {
  const bytes = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, SCRYPT_OPTIONS, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
  return SCRYPT_VERSION + toBase64Url(bytes);
}

function deriveLegacyPassword(password: string, salt: Uint8Array, iterations: number) {
  // Keep the original PBKDF2 output for existing accounts on hosts with a lower native cap.
  return toBase64Url(pbkdf2(sha256Hash, password, salt, { c: iterations, dkLen: 32 }));
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return toBase64Url(new Uint8Array(digest));
}

function constantTimeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export class RegistrationError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export async function registerPasswordUser(emailInput: string, displayNameInput: string, password: string) {
  const email = normalizeEmail(emailInput);
  const displayName = displayNameInput.trim().slice(0, 40);
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new RegistrationError("請輸入有效的 Email");
  if (!displayName) throw new RegistrationError("請輸入顯示名稱");
  if (password.length < 8 || password.length > 128) throw new RegistrationError("密碼需為 8 至 128 個字元");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const passwordHash = await derivePassword(password, salt);
  const user: PasswordUser = { id: crypto.randomUUID(), email, displayName, homeSchool: DEFAULT_HOME_SCHOOL };
  try {
    await getDatabase().prepare("INSERT INTO password_users (id, email, display_name, password_salt, password_hash, password_iterations, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(user.id, user.email, user.displayName, toBase64Url(salt), passwordHash, 0, Date.now()).run();
  } catch (error) {
    if (String(error).toLowerCase().includes("unique")) throw new RegistrationError("這個 Email 已經註冊", 409);
    throw error;
  }
  return user;
}

export async function authenticatePasswordUser(emailInput: string, password: string) {
  if (password.length < 8 || password.length > 128) return null;
  const email = normalizeEmail(emailInput);
  const row = await getDatabase().prepare("SELECT id, email, display_name AS displayName, home_school AS homeSchool, password_salt AS passwordSalt, password_hash AS passwordHash, password_iterations AS passwordIterations FROM password_users WHERE email = ? LIMIT 1")
    .bind(email).first<PasswordUser & { passwordSalt: string; passwordHash: string; passwordIterations: number }>();
  if (!row) {
    // 找不到帳號時也跑一次同樣成本的 scrypt，讓回應時間不會透露這個 Email 有沒有註冊。
    await derivePassword(password, UNKNOWN_USER_SALT);
    return null;
  }
  const salt = fromBase64Url(row.passwordSalt);
  const candidate = row.passwordHash.startsWith(SCRYPT_VERSION)
    ? await derivePassword(password, salt)
    : deriveLegacyPassword(password, salt, row.passwordIterations);
  return constantTimeEqual(candidate, row.passwordHash) ? { id: row.id, email: row.email, displayName: row.displayName, homeSchool: parseSchool(row.homeSchool) ?? DEFAULT_HOME_SCHOOL } : null;
}

export async function createPasswordSession(userId: string) {
  const token = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256(token);
  const now = Date.now();
  await getDatabase().prepare("INSERT INTO password_sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), userId, tokenHash, now + SESSION_MAX_AGE_SECONDS * 1000, now).run();
  return token;
}

export async function destroyPasswordSession(token: string | undefined) {
  if (!token) return;
  await getDatabase().prepare("DELETE FROM password_sessions WHERE token_hash = ?").bind(await sha256(token)).run();
}

export async function getCurrentPasswordUser(): Promise<PasswordUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const now = Date.now();
  const row = await getDatabase().prepare(`SELECT u.id, u.email, u.display_name AS displayName, u.home_school AS homeSchool
    FROM password_sessions s JOIN password_users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1`).bind(await sha256(token), now).first<PasswordUser>();
  return row ? { ...row, homeSchool: parseSchool(row.homeSchool) ?? DEFAULT_HOME_SCHOOL } : null;
}

export async function setHomeSchool(userId: string, homeSchool: School) {
  await getDatabase().prepare("UPDATE password_users SET home_school = ? WHERE id = ?").bind(homeSchool, userId).run();
}

export function passwordSessionCookie(token: string, request: Request) {
  return { name: SESSION_COOKIE, value: token, httpOnly: true, sameSite: "lax" as const, secure: new URL(request.url).protocol === "https:", path: "/", maxAge: SESSION_MAX_AGE_SECONDS };
}
