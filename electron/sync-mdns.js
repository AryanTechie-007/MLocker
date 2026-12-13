/**
 * Lightweight pure-Node mDNS / DNS-SD responder for `_mlocker._tcp.local.`
 * Enables Android's built-in `NsdManager` to discover Desktop automatically on
 * home/LAN Wi-Fi without external native dependencies.
 */

const dgram = require("node:dgram");
const os = require("node:os");

const MDNS_ADDR = "224.0.0.251";
const MDNS_PORT = 5353;
const SERVICE_TYPE = "_mlocker._tcp.local";
const META_SERVICE = "_services._dns-sd._udp.local";

function getLanIpv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addrs = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === "IPv4" && !info.internal) {
        addrs.push(info.address);
      }
    }
  }
  return addrs;
}

function encodeDnsName(name) {
  const labels = name
    .replace(/\.$/, "")
    .split(".")
    .filter(Boolean);
  const parts = [];
  for (const label of labels) {
    const buf = Buffer.from(label, "utf8").subarray(0, 63);
    parts.push(Buffer.from([buf.length]), buf);
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

function decodeDnsName(buf, startOffset) {
  const labels = [];
  let offset = startOffset;
  let nextOffset = -1;
  let jumps = 0;

  while (offset < buf.length && jumps < 32) {
    const len = buf[offset];
    if (len === 0) {
      if (nextOffset === -1) nextOffset = offset + 1;
      return { name: labels.join("."), nextOffset };
    }
    if ((len & 0xc0) === 0xc0) {
      if (offset + 1 >= buf.length) return null;
      if (nextOffset === -1) nextOffset = offset + 2;
      offset = ((len & 0x3f) << 8) | buf[offset + 1];
      jumps++;
      continue;
    }
    if (len > 63 || offset + 1 + len > buf.length) return null;
    labels.push(buf.subarray(offset + 1, offset + 1 + len).toString("utf8"));
    offset += 1 + len;
  }
  return null;
}

function buildResourceRecord(name, type, cls, ttl, rdata) {
  const header = Buffer.alloc(10);
  header.writeUInt16BE(type, 0);
  header.writeUInt16BE(cls, 2);
  header.writeUInt32BE(ttl, 4);
  header.writeUInt16BE(rdata.length, 8);
  return Buffer.concat([encodeDnsName(name), header, rdata]);
}

function encodeTxtRdata(entries) {
  const parts = entries.map((entry) => {
    const b = Buffer.from(entry, "utf8").subarray(0, 255);
    return Buffer.concat([Buffer.from([b.length]), b]);
  });
  return parts.length > 0 ? Buffer.concat(parts) : Buffer.from([0]);
}

function encodeSrvRdata(port, targetName) {
  const head = Buffer.alloc(6);
  head.writeUInt16BE(0, 0); // priority
  head.writeUInt16BE(0, 2); // weight
  head.writeUInt16BE(port, 4);
  return Buffer.concat([head, encodeDnsName(targetName)]);
}

function encodeARdata(ipv4) {
  const octets = ipv4.split(".").map((n) => Number(n));
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return Buffer.from(octets);
}

function createMdnsResponder({ instanceName, hostLabel, port, txtRecords, logger = console.log }) {
  let socket = null;
  let announceTimer = null;
  const cleanInstance = `${instanceName.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "MLocker"}.${SERVICE_TYPE}`;
  const targetHost = `${hostLabel.replace(/[^A-Za-z0-9-]/g, "").slice(0, 40) || "mlocker-host"}.local`;

  function buildResponsePacket({ includeMeta = false, ttl = 120 } = {}) {
    const addrs = getLanIpv4Addresses();
    if (addrs.length === 0) return null;

    const answers = [];
    if (includeMeta) {
      answers.push(buildResourceRecord(META_SERVICE, 12, 0x0001, ttl, encodeDnsName(SERVICE_TYPE)));
    }
    answers.push(buildResourceRecord(SERVICE_TYPE, 12, 0x0001, ttl, encodeDnsName(cleanInstance)));
    answers.push(buildResourceRecord(cleanInstance, 33, 0x8001, ttl, encodeSrvRdata(port, targetHost)));
    answers.push(buildResourceRecord(cleanInstance, 16, 0x8001, ttl, encodeTxtRdata(txtRecords)));
    for (const ip of addrs) {
      const rdata = encodeARdata(ip);
      if (rdata) answers.push(buildResourceRecord(targetHost, 1, 0x8001, ttl, rdata));
    }

    const header = Buffer.alloc(12);
    header.writeUInt16BE(0, 0); // transaction id
    header.writeUInt16BE(0x8400, 2); // standard response, authoritative
    header.writeUInt16BE(0, 4); // qdcount
    header.writeUInt16BE(answers.length, 6); // ancount
    header.writeUInt16BE(0, 8);
    header.writeUInt16BE(0, 10);
    return Buffer.concat([header, ...answers]);
  }

  function sendPacket(packet, rinfo) {
    if (!socket || !packet) return;
    const targetPort = rinfo && rinfo.port !== MDNS_PORT ? rinfo.port : MDNS_PORT;
    const targetAddr = rinfo && rinfo.port !== MDNS_PORT ? rinfo.address : MDNS_ADDR;
    try {
      socket.send(packet, targetPort, targetAddr);
    } catch {
      // Best effort on LAN
    }
  }

  function start() {
    try {
      socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
      socket.on("error", (err) => {
        logger(`[MLocker mDNS] Non-fatal socket error: ${err.message}`);
      });
      socket.on("message", (msg, rinfo) => {
        if (msg.length < 12) return;
        const flags = msg.readUInt16BE(2);
        if ((flags & 0x8000) !== 0) return; // ignore responses
        const qdcount = msg.readUInt16BE(4);
        if (qdcount === 0 || qdcount > 20) return;

        let offset = 12;
        let matchedService = false;
        let matchedMeta = false;
        for (let i = 0; i < qdcount; i++) {
          const decoded = decodeDnsName(msg, offset);
          if (!decoded || decoded.nextOffset + 4 > msg.length) break;
          const qtype = msg.readUInt16BE(decoded.nextOffset);
          offset = decoded.nextOffset + 4;
          const qname = decoded.name.toLowerCase();
          if (
            qname === SERVICE_TYPE ||
            qname === cleanInstance.toLowerCase() ||
            qname === targetHost.toLowerCase()
          ) {
            if (qtype === 12 || qtype === 33 || qtype === 16 || qtype === 1 || qtype === 255) {
              matchedService = true;
            }
          } else if (qname === META_SERVICE && (qtype === 12 || qtype === 255)) {
            matchedMeta = true;
          }
        }
        if (matchedService || matchedMeta) {
          sendPacket(buildResponsePacket({ includeMeta: matchedMeta }), rinfo);
        }
      });
      socket.bind(MDNS_PORT, () => {
        try {
          socket.addMembership(MDNS_ADDR);
          socket.setMulticastTTL(255);
          socket.setMulticastLoopback(true);
        } catch {
          // Ignore multicast membership failures on restricted interfaces
        }
        sendPacket(buildResponsePacket({ includeMeta: true }));
      });
      announceTimer = setInterval(() => {
        sendPacket(buildResponsePacket({ includeMeta: false }));
      }, 60 * 1000);
      if (announceTimer.unref) announceTimer.unref();
    } catch (err) {
      logger(`[MLocker mDNS] Disabled (${err.message})`);
    }
  }

  function stop() {
    if (announceTimer) {
      clearInterval(announceTimer);
      announceTimer = null;
    }
    if (socket) {
      try {
        sendPacket(buildResponsePacket({ ttl: 0 }));
      } catch {}
      try {
        socket.close();
      } catch {}
      socket = null;
    }
  }

  return { start, stop };
}

module.exports = {
  getLanIpv4Addresses,
  createMdnsResponder,
};
