import { EventEmitter } from "node:events";

export interface SyncChangeNotification {
  userId: string;
  source: "local" | "lan" | "folder";
  deviceId?: string;
  cursor?: number;
  at: number;
}

const globalForSyncBus = globalThis as unknown as {
  mlockerSyncEmitter?: EventEmitter;
};

function getEmitter(): EventEmitter {
  if (!globalForSyncBus.mlockerSyncEmitter) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(100);
    globalForSyncBus.mlockerSyncEmitter = emitter;
  }
  return globalForSyncBus.mlockerSyncEmitter;
}

/**
 * Announces a change to local UI subscribers and connected LAN peers.
 */
export function emitSyncChanged(
  userId: string,
  details: Omit<SyncChangeNotification, "userId" | "at">
): void {
  const payload: SyncChangeNotification = {
    userId,
    at: Date.now(),
    ...details,
  };
  getEmitter().emit(`sync:${userId}`, payload);
}

/**
 * Subscribes to sync notifications for a specific authenticated userId.
 */
export function subscribeSyncChanged(
  userId: string,
  listener: (event: SyncChangeNotification) => void
): () => void {
  const emitter = getEmitter();
  const channel = `sync:${userId}`;
  emitter.on(channel, listener);
  return () => {
    emitter.off(channel, listener);
  };
}
