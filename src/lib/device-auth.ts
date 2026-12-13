import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import type { DeviceKind } from "@/lib/domain/validation";

/**
 * Scoped, revocable credentials for paired devices (the browser extension).
 * Tokens are random and shown once; only their SHA-256 hash is stored, so a
 * copy of the database can't be used to act as a device.
 */

export const DEVICE_TOKEN_PREFIX = "mlk_";
export const PAIRING_CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_DEVICES_PER_USER = 20;
const LAST_SEEN_THROTTLE_MS = 60 * 1000;

// No 0/O/1/I: codes are read off one screen and typed into another.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function hashSecret(secret: string): string {
  return crypto.createHash("sha256").update(secret, "utf8").digest("hex");
}

export function newDeviceToken(): string {
  return DEVICE_TOKEN_PREFIX + crypto.randomBytes(32).toString("base64url");
}

/** "ABCD-EF23": 8 characters from a 32-letter alphabet (40 bits), valid for 10 minutes. */
export function newPairingCode(): string {
  const bytes = crypto.randomBytes(8);
  const chars = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** Canonical form for hashing: upper case, separators dropped. Null if it can't be a code. */
export function normalizePairingCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 8 || [...code].some((c) => !CODE_ALPHABET.includes(c))) return null;
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export interface DeviceAuth {
  userId: string;
  deviceId: string;
}

function bearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const m = header.match(/^Bearer\s+(\S+)$/);
  return m ? m[1] : "";
}

/**
 * The device a bearer token belongs to, or null if missing, unknown, revoked
 * or of another kind (an extension token can't sync, a sync token can't track).
 */
export async function authenticateDevice(req: Request, kind: DeviceKind): Promise<DeviceAuth | null> {
  const token = bearerToken(req);
  if (!token || !token.startsWith(DEVICE_TOKEN_PREFIX) || token.length > 200) return null;
  const device = await prisma.device.findUnique({
    where: { tokenHash: hashSecret(token) },
    select: { id: true, userId: true, kind: true, revokedAt: true, lastSeenAt: true },
  });
  if (!device || device.revokedAt || device.kind !== kind) return null;
  const now = Date.now();
  if (!device.lastSeenAt || now - device.lastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS) {
    await prisma.device.updateMany({ where: { id: device.id, revokedAt: null }, data: { lastSeenAt: new Date(now) } });
  }
  return { userId: device.userId, deviceId: device.id };
}

/**
 * Who is making a tracking request: a paired device (bearer token) or the
 * signed-in user (cookie). A request that carries a token is judged on the
 * token alone, so a revoked device never falls back to a browser session.
 */
export async function getTrackingAuth(req: Request): Promise<{ userId: string; deviceId: string | null } | null> {
  if (bearerToken(req) !== null) return authenticateDevice(req, "extension");
  const userId = await getUserId();
  return userId ? { userId, deviceId: null } : null;
}

/**
 * Verifies the per-boot bridge header when running behind Electron's TLS LAN
 * sync gateway (where MLOCKER_LAN_BRIDGE_SECRET is configured).
 */
export function hasValidLanBridgeSecret(req: Request): boolean {
  const expected = process.env.MLOCKER_LAN_BRIDGE_SECRET;
  if (!expected) return true;
  const provided = req.headers.get("x-mlocker-lan-bridge") ?? "";
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Authenticates a paired mobile sync peer via Bearer mlk_ token + bridge check.
 */
export async function getMobileSyncAuth(req: Request): Promise<DeviceAuth | null> {
  if (!hasValidLanBridgeSecret(req)) return null;
  return authenticateDevice(req, "mobile");
}
