/**
 * Pure Node.js ECDSA P-256 self-signed X.509 v3 certificate generator & SPKI
 * pin calculator for the Desktop LAN Sync TLS server. Requires zero external
 * binaries (no openssl CLI dependency on Windows).
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

function derLength(len) {
  if (len < 0x80) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag, content) {
  const body = Buffer.isBuffer(content) ? content : Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), derLength(body.length), body]);
}

const derSeq = (...items) => derTag(0x30, items);
const derSet = (...items) => derTag(0x31, items);
const derExplicit = (index, item) => derTag(0xa0 | index, item);
const derOctet = (buf) => derTag(0x04, buf);
const derUtf8 = (str) => derTag(0x0c, Buffer.from(str, "utf8"));
const derUtcTime = (date) => {
  const pad = (n) => String(n).padStart(2, "0");
  const yy = pad(date.getUTCFullYear() % 100);
  const mm = pad(date.getUTCMonth() + 1);
  const dd = pad(date.getUTCDate());
  const hh = pad(date.getUTCHours());
  const mi = pad(date.getUTCMinutes());
  const ss = pad(date.getUTCSeconds());
  return derTag(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, "ascii"));
};

function derInteger(bufOrNum) {
  let buf =
    typeof bufOrNum === "number"
      ? Buffer.from([bufOrNum])
      : Buffer.from(bufOrNum);
  // Strip redundant leading 0x00 bytes while preserving positive sign
  while (buf.length > 1 && buf[0] === 0x00 && (buf[1] & 0x80) === 0) {
    buf = buf.subarray(1);
  }
  if (buf[0] & 0x80) {
    buf = Buffer.concat([Buffer.from([0x00]), buf]);
  }
  return derTag(0x02, buf);
}

function derBitString(buf, unusedBits = 0) {
  return derTag(0x03, Buffer.concat([Buffer.from([unusedBits]), buf]));
}

function derOid(oidStr) {
  const parts = oidStr.split(".").map((s) => Number(s));
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i];
    if (v === 0) {
      out.push(0);
      continue;
    }
    const stack = [];
    while (v > 0) {
      stack.unshift((v & 0x7f) | (stack.length > 0 ? 0x80 : 0));
      v >>= 7;
    }
    out.push(...stack);
  }
  return derTag(0x06, Buffer.from(out));
}

function derBoolean(value) {
  return derTag(0x01, Buffer.from([value ? 0xff : 0x00]));
}

function toPem(label, der) {
  const b64 = der.toString("base64").match(/.{1,64}/g)?.join("\n") ?? "";
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`;
}

function generateSelfSignedSyncCert() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });

  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  const keyPem = privateKey.export({ type: "pkcs8", format: "pem" });

  // Serial positive 16-byte integer
  const serialBytes = crypto.randomBytes(16);
  serialBytes[0] &= 0x7f;
  if (serialBytes[0] === 0) serialBytes[0] = 0x01;

  // ecdsa-with-SHA256 (RFC 5758 — no NULL parameter)
  const sigAlg = derSeq(derOid("1.2.840.10045.4.3.2"));
  const name = derSeq(derSet(derSeq(derOid("2.5.4.3"), derUtf8("MLocker Local Sync"))));

  const now = new Date();
  const notBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  // Keep <= 2049 for UTCTime compatibility
  const notAfter = new Date(Math.min(Date.UTC(2045, 0, 1), now.getTime() + 10 * 365 * 24 * 60 * 60 * 1000));
  const validity = derSeq(derUtcTime(notBefore), derUtcTime(notAfter));

  // Extensions: BasicConstraints(CA=false), KeyUsage(digitalSignature|keyEncipherment), ExtKeyUsage(serverAuth)
  const extBasicConstraints = derSeq(
    derOid("2.5.29.19"),
    derBoolean(true),
    derOctet(derSeq())
  );
  const extKeyUsage = derSeq(
    derOid("2.5.29.15"),
    derBoolean(true),
    derOctet(derBitString(Buffer.from([0xa0]), 5))
  );
  const extServerAuth = derSeq(
    derOid("2.5.29.37"),
    derOctet(derSeq(derOid("1.3.6.1.5.5.7.3.1")))
  );
  const extensions = derExplicit(
    3,
    derSeq(extBasicConstraints, extKeyUsage, extServerAuth)
  );

  const tbsCertificate = derSeq(
    derExplicit(0, derInteger(2)), // v3
    derInteger(serialBytes),
    sigAlg,
    name,
    validity,
    name,
    spkiDer,
    extensions
  );

  const signature = crypto.sign("sha256", tbsCertificate, privateKey);
  const certDer = derSeq(tbsCertificate, sigAlg, derBitString(signature, 0));
  const certPem = toPem("CERTIFICATE", certDer);
  const pin = computeSpkiPin(certPem);

  return { keyPem, certPem, pin };
}

function computeSpkiPin(certPem) {
  const x509 = new crypto.X509Certificate(certPem);
  const spkiDer = x509.publicKey.export({ type: "spki", format: "der" });
  const hash = crypto.createHash("sha256").update(spkiDer).digest("base64");
  return `sha256/${hash}`;
}

/**
 * Loads or generates a persistent self-signed ECDSA P-256 TLS keypair in
 * userDataDir and returns { keyPem, certPem, pin }.
 */
function ensureSyncTlsIdentity(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const keyPath = path.join(userDataDir, "sync-key.pem");
  const certPath = path.join(userDataDir, "sync-cert.pem");

  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    try {
      const keyPem = fs.readFileSync(keyPath, "utf8");
      const certPem = fs.readFileSync(certPath, "utf8");
      const x509 = new crypto.X509Certificate(certPem);
      const validToMs = Date.parse(x509.validTo);
      if (Number.isFinite(validToMs) && validToMs > Date.now() + 30 * 24 * 60 * 60 * 1000) {
        return { keyPem, certPem, pin: computeSpkiPin(certPem) };
      }
    } catch {
      // Regenerate if corrupt or expired
    }
  }

  const generated = generateSelfSignedSyncCert();
  fs.writeFileSync(keyPath, generated.keyPem, { encoding: "utf8", mode: 0o600 });
  fs.writeFileSync(certPath, generated.certPem, { encoding: "utf8" });
  return generated;
}

module.exports = {
  generateSelfSignedSyncCert,
  computeSpkiPin,
  ensureSyncTlsIdentity,
};
