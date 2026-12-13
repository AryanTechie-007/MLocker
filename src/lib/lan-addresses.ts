import os from "node:os";

/**
 * Returns non-internal IPv4 addresses sorted with private home LAN ranges
 * first, Tailscale/CGNAT next, and link-local (169.254.*) excluded.
 */
export function getLanIpv4Addresses(): string[] {
  const ifaces = os.networkInterfaces();
  const addrs: string[] = [];
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family !== "IPv4" || info.internal) continue;
      if (info.address.startsWith("169.254.")) continue;
      addrs.push(info.address);
    }
  }
  const rank = (ip: string) => {
    if (ip.startsWith("192.168.")) return 0;
    if (ip.startsWith("10.")) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
    if (ip.startsWith("100.")) return 3; // Tailscale CGNAT
    return 4;
  };
  return Array.from(new Set(addrs)).sort((a, b) => rank(a) - rank(b));
}
