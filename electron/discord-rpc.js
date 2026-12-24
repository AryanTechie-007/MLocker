/**
 * Optional zero-dependency Discord Rich Presence IPC client for Electron.
 * Strictly OFF by default; only connects to local Discord IPC pipe when the
 * user opts in. Never touches any external network endpoint.
 */
const net = require("node:net");
const crypto = require("node:crypto");

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;

function encodeFrame(opcode, payload) {
  const json = Buffer.from(JSON.stringify(payload), "utf8");
  const header = Buffer.alloc(8);
  header.writeInt32LE(opcode, 0);
  header.writeInt32LE(json.length, 4);
  return Buffer.concat([header, json]);
}

function getIpcSocketPath(index = 0) {
  if (process.platform === "win32") {
    return `\\\\?\\pipe\\discord-ipc-${index}`;
  }
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || "/tmp";
  return `${base}/discord-ipc-${index}`;
}

function createDiscordRpcController({ clientId = null, logger = () => {} } = {}) {
  let socket = null;
  let connected = false;

  function disconnect() {
    if (socket) {
      try {
        socket.destroy();
      } catch {}
      socket = null;
    }
    connected = false;
  }

  function connect() {
    if (!clientId || connected || socket) return false;
    try {
      const sock = net.createConnection(getIpcSocketPath(0));
      sock.once("connect", () => {
        socket = sock;
        sock.write(encodeFrame(OP_HANDSHAKE, { v: 1, client_id: clientId }));
        connected = true;
      });
      sock.on("error", () => disconnect());
      sock.on("close", () => disconnect());
      return true;
    } catch (err) {
      logger(`[Discord RPC] Unavailable: ${err?.message || err}`);
      disconnect();
      return false;
    }
  }

  function setActivity({ title, details, state } = {}) {
    if (!connected || !socket || !title) return false;
    try {
      socket.write(
        encodeFrame(OP_FRAME, {
          cmd: "SET_ACTIVITY",
          args: {
            pid: process.pid,
            activity: {
              details: String(details || title).slice(0, 128),
              state: String(state || "Tracked via MLocker").slice(0, 128),
              timestamps: { start: Math.floor(Date.now() / 1000) },
            },
          },
          nonce: crypto.randomUUID(),
        })
      );
      return true;
    } catch {
      disconnect();
      return false;
    }
  }

  function clearActivity() {
    if (!connected || !socket) return false;
    try {
      socket.write(
        encodeFrame(OP_FRAME, {
          cmd: "SET_ACTIVITY",
          args: { pid: process.pid, activity: null },
          nonce: crypto.randomUUID(),
        })
      );
      return true;
    } catch {
      disconnect();
      return false;
    }
  }

  return {
    connect,
    disconnect,
    setActivity,
    clearActivity,
    isConnected: () => connected,
  };
}

module.exports = { createDiscordRpcController, encodeFrame, getIpcSocketPath };
