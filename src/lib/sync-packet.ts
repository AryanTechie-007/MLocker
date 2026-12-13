import crypto from "node:crypto";
import {
  DELTA_PACKET_FORMAT,
  SYNC_PROTOCOL_VERSION,
  SyncDeltaEnvelopeSchema,
  type SyncDeltaEnvelope,
} from "@/lib/domain/sync";

const MAGIC = Buffer.from("MLKS", "ascii");
const PACKET_VERSION = 0x01;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MIN_PACKET_BYTES = MAGIC.length + 1 + IV_BYTES + TAG_BYTES;
export const MAX_SYNC_PACKET_BYTES = 10 * 1024 * 1024; // 10 MB

export class SyncPacketError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncPacketError";
  }
}

function decodeKey(folderKeyBase64: string): Buffer {
  const key = Buffer.from(folderKeyBase64, "base64");
  if (key.length !== 32) {
    throw new SyncPacketError("Folder encryption key must be 32 bytes");
  }
  return key;
}

function buildAad(syncNamespaceId: string, originDeviceId: string, seq: number): Buffer {
  return Buffer.from(
    `mlocker-sync-v1|${syncNamespaceId}|${originDeviceId}|${seq}`,
    "utf8"
  );
}

/**
 * Encrypts and authenticates a SyncDeltaEnvelope into the .mlsync binary format:
 * [MLKS (4B)] [0x01 (1B)] [IV (12B)] [ciphertext || authTag (16B)]
 */
export function sealSyncPacket(
  envelope: SyncDeltaEnvelope,
  folderKeyBase64: string
): Buffer {
  const validated = SyncDeltaEnvelopeSchema.parse(envelope);
  if (
    validated.format !== DELTA_PACKET_FORMAT ||
    validated.version !== SYNC_PROTOCOL_VERSION
  ) {
    throw new SyncPacketError("Unsupported sync envelope version");
  }
  const key = decodeKey(folderKeyBase64);
  const iv = crypto.randomBytes(IV_BYTES);
  const aad = buildAad(
    validated.syncNamespaceId,
    validated.originDeviceId,
    validated.seq
  );
  const plaintext = Buffer.from(JSON.stringify(validated), "utf8");

  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const out = Buffer.concat([
    MAGIC,
    Buffer.from([PACKET_VERSION]),
    iv,
    ciphertext,
    tag,
  ]);
  if (out.length > MAX_SYNC_PACKET_BYTES) {
    throw new SyncPacketError("Sync packet exceeds maximum allowed size");
  }
  return out;
}

/**
 * Verifies, decrypts, and validates a .mlsync binary packet, binding AAD to
 * the expected namespace, sender device directory, and sequence number.
 */
export function openSyncPacket(
  packet: Buffer,
  folderKeyBase64: string,
  expected: { syncNamespaceId: string; originDeviceId: string; seq: number }
): SyncDeltaEnvelope {
  if (packet.length < MIN_PACKET_BYTES) {
    throw new SyncPacketError("Sync packet is truncated");
  }
  if (packet.length > MAX_SYNC_PACKET_BYTES) {
    throw new SyncPacketError("Sync packet exceeds maximum allowed size");
  }
  if (!packet.subarray(0, 4).equals(MAGIC)) {
    throw new SyncPacketError("Invalid sync packet magic header");
  }
  if (packet[4] !== PACKET_VERSION) {
    throw new SyncPacketError(`Unsupported sync packet version: ${packet[4]}`);
  }

  const key = decodeKey(folderKeyBase64);
  const ivStart = 5;
  const ciphertextStart = ivStart + IV_BYTES;
  const tagStart = packet.length - TAG_BYTES;

  const iv = packet.subarray(ivStart, ciphertextStart);
  const ciphertext = packet.subarray(ciphertextStart, tagStart);
  const tag = packet.subarray(tagStart);
  const aad = buildAad(
    expected.syncNamespaceId,
    expected.originDeviceId,
    expected.seq
  );

  let plaintext: Buffer;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new SyncPacketError("Sync packet failed authentication or decryption");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(plaintext.toString("utf8"));
  } catch {
    throw new SyncPacketError("Sync packet payload is not valid JSON");
  }

  const validated = SyncDeltaEnvelopeSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new SyncPacketError("Sync packet envelope failed schema validation");
  }

  const env = validated.data;
  if (
    env.syncNamespaceId !== expected.syncNamespaceId ||
    env.originDeviceId !== expected.originDeviceId ||
    env.seq !== expected.seq
  ) {
    throw new SyncPacketError("Sync packet metadata does not match expected sender");
  }

  return env;
}
