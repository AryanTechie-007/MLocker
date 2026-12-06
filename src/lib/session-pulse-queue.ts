/**
 * Client-side heartbeat delivery queue for activity sessions.
 *
 * Guarantees:
 * - Pulses are delivered strictly in order, one at a time.
 * - Each pulse carries its own sessionId, so ending a session in the UI never
 *   discards a STOP/PAUSE/DISCARD that is still waiting to be sent.
 * - Sequence numbers are assigned when a pulse is first sent (not when queued),
 *   so a rejected pulse never leaves a gap that breaks every later pulse.
 *   A retried pulse keeps its sequence number and nonce, so the server can
 *   recognise it as an idempotent duplicate.
 * - Network failures retry with exponential backoff instead of a tight loop.
 *
 * Framework-free apart from the injected `send`/`classifyError` functions.
 */

import { ApiError } from "./api-client";

export type PulseEventType = "HEARTBEAT" | "PAUSE" | "RESUME" | "STOP" | "DISCARD";

export interface PulseInput {
  sessionId: string;
  userMediaId: string;
  eventType: PulseEventType;
  durationSeconds: number;
  isFocused: boolean;
  timestamp: string;
}

export interface HeartbeatBody extends PulseInput {
  sequenceNumber: number;
  clientNonce: string;
}

export interface SendResult {
  activeSeconds?: number;
  status?: string;
  /** Hours the server added to a game's playtime when this pulse ended the session. */
  hoursAdded?: number;
  hoursPlayed?: number;
}

export interface PulseOutcome {
  delivered: boolean;
  activeSeconds?: number;
  status?: string;
  hoursAdded?: number;
  hoursPlayed?: number;
  /** Set when the pulse was not delivered. */
  reason?: string;
}

export type ErrorAction =
  | { kind: "retry"; serverError?: boolean }
  | { kind: "resync"; nextSequence: number }
  | { kind: "session_ended"; reason: string }
  | { kind: "drop"; reason: string };

export interface PulseQueueOptions {
  send: (body: HeartbeatBody) => Promise<SendResult>;
  classifyError?: (err: unknown, body: HeartbeatBody) => ErrorAction;
  onSessionEnded?: (sessionId: string, reason: string) => void;
  /** Injected for tests; defaults to setTimeout/clearTimeout. */
  schedule?: (fn: () => void, ms: number) => () => void;
  createNonce?: () => string;
  initialRetryMs?: number;
  maxRetryMs?: number;
  /** How many times a JSON 5xx response is retried before the pulse is dropped. */
  maxServerErrorAttempts?: number;
}

interface Entry {
  input: PulseInput;
  sequenceNumber?: number;
  clientNonce?: string;
  serverErrorAttempts: number;
  resolve: (outcome: PulseOutcome) => void;
}

function defaultNonce(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `client_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

function readNumber(details: unknown, key: string): number | undefined {
  if (details && typeof details === "object" && key in details) {
    const value = (details as Record<string, unknown>)[key];
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
  }
  return undefined;
}

/**
 * Maps errors thrown by apiFetch for POST /api/sessions/heartbeat to a queue action.
 */
export function classifyHeartbeatError(err: unknown, body: HeartbeatBody): ErrorAction {
  if (!(err instanceof ApiError)) {
    return { kind: "retry" };
  }
  if (err.isNetworkError || err.isNonJsonError) {
    return { kind: "retry" };
  }
  if (err.status === 401) {
    return { kind: "session_ended", reason: "unauthorized" };
  }
  if (err.status === 404) {
    return { kind: "session_ended", reason: "not_found" };
  }
  if (err.status === 409) {
    switch (err.code) {
      case "SESSION_SEALED":
        return { kind: "session_ended", reason: "sealed" };
      case "SEQUENCE_GAP": {
        const expected = readNumber(err.details, "expectedSequence");
        return expected !== undefined
          ? { kind: "resync", nextSequence: expected }
          : { kind: "drop", reason: "sequence_gap" };
      }
      case "STALE_SEQUENCE": {
        const current = readNumber(err.details, "currentSequence");
        return current !== undefined
          ? { kind: "resync", nextSequence: current + 1 }
          : { kind: "drop", reason: "stale_sequence" };
      }
      case "NONCE_COLLISION":
        return { kind: "resync", nextSequence: body.sequenceNumber + 1 };
      case "CONCURRENCY_CONFLICT":
        return { kind: "retry" };
      default:
        return { kind: "drop", reason: err.code ?? "conflict" };
    }
  }
  if (err.status !== undefined && err.status >= 500) {
    return { kind: "retry", serverError: true };
  }
  return { kind: "drop", reason: err.code ?? `http_${err.status ?? "unknown"}` };
}

export class PulseQueue {
  private queue: Entry[] = [];
  private nextSequence = new Map<string, number>();
  private draining = false;
  private cancelRetry: (() => void) | null = null;
  private retryDelay: number;
  private disposed = false;

  private readonly send: PulseQueueOptions["send"];
  private readonly classifyError: NonNullable<PulseQueueOptions["classifyError"]>;
  private readonly onSessionEnded?: PulseQueueOptions["onSessionEnded"];
  private readonly schedule: NonNullable<PulseQueueOptions["schedule"]>;
  private readonly createNonce: () => string;
  private readonly initialRetryMs: number;
  private readonly maxRetryMs: number;
  private readonly maxServerErrorAttempts: number;

  constructor(options: PulseQueueOptions) {
    this.send = options.send;
    this.classifyError = options.classifyError ?? classifyHeartbeatError;
    this.onSessionEnded = options.onSessionEnded;
    this.schedule =
      options.schedule ??
      ((fn, ms) => {
        const id = setTimeout(fn, ms);
        return () => clearTimeout(id);
      });
    this.createNonce = options.createNonce ?? defaultNonce;
    this.initialRetryMs = options.initialRetryMs ?? 1000;
    this.maxRetryMs = options.maxRetryMs ?? 30000;
    this.maxServerErrorAttempts = options.maxServerErrorAttempts ?? 3;
    this.retryDelay = this.initialRetryMs;
  }

  /** Registers a session so its first pulse uses lastSequenceNumber + 1. */
  startSession(sessionId: string, lastSequenceNumber = 0): void {
    this.nextSequence.set(sessionId, lastSequenceNumber + 1);
  }

  get pendingCount(): number {
    return this.queue.length;
  }

  hasPending(sessionId: string): boolean {
    return this.queue.some((e) => e.input.sessionId === sessionId);
  }

  /** The sequence number the next new pulse for this session would use. */
  peekNextSequence(sessionId: string): number {
    return this.nextSequence.get(sessionId) ?? 1;
  }

  /** Marks a sequence number as used outside the queue (e.g. a sendBeacon on page unload). */
  consumeSequence(sessionId: string): number {
    const seq = this.peekNextSequence(sessionId);
    this.nextSequence.set(sessionId, seq + 1);
    return seq;
  }

  enqueue(input: PulseInput): Promise<PulseOutcome> {
    return new Promise<PulseOutcome>((resolve) => {
      if (this.disposed) {
        resolve({ delivered: false, reason: "disposed" });
        return;
      }
      this.queue.push({ input, serverErrorAttempts: 0, resolve });
      void this.drain();
    });
  }

  /** Stops scheduled retries. Pulses still queued are resolved as undelivered. */
  dispose(): void {
    this.disposed = true;
    this.cancelRetry?.();
    this.cancelRetry = null;
    for (const entry of this.queue.splice(0)) {
      entry.resolve({ delivered: false, reason: "disposed" });
    }
  }

  /** Forces an immediate delivery attempt (e.g. when the browser comes back online). */
  retryNow(): void {
    if (this.cancelRetry) {
      this.cancelRetry();
      this.cancelRetry = null;
    }
    this.retryDelay = this.initialRetryMs;
    void this.drain();
  }

  private scheduleRetry(): void {
    if (this.cancelRetry || this.disposed) return;
    const delay = this.retryDelay;
    this.retryDelay = Math.min(this.retryDelay * 2, this.maxRetryMs);
    this.cancelRetry = this.schedule(() => {
      this.cancelRetry = null;
      void this.drain();
    }, delay);
  }

  private endSession(sessionId: string, reason: string): void {
    const remaining: Entry[] = [];
    for (const entry of this.queue) {
      if (entry.input.sessionId === sessionId) {
        entry.resolve({ delivered: false, reason });
      } else {
        remaining.push(entry);
      }
    }
    this.queue = remaining;
    this.nextSequence.delete(sessionId);
    this.onSessionEnded?.(sessionId, reason);
  }

  private async drain(): Promise<void> {
    if (this.draining || this.cancelRetry || this.disposed) return;
    this.draining = true;
    try {
      while (this.queue.length > 0 && !this.disposed) {
        const entry = this.queue[0];
        const { sessionId } = entry.input;

        if (entry.sequenceNumber === undefined || entry.clientNonce === undefined) {
          entry.sequenceNumber = this.peekNextSequence(sessionId);
          entry.clientNonce = this.createNonce();
        }

        const body: HeartbeatBody = {
          ...entry.input,
          sequenceNumber: entry.sequenceNumber,
          clientNonce: entry.clientNonce,
        };

        try {
          const result = await this.send(body);
          this.queue.shift();
          this.nextSequence.set(sessionId, body.sequenceNumber + 1);
          this.retryDelay = this.initialRetryMs;
          entry.resolve({
            delivered: true,
            activeSeconds: result.activeSeconds,
            status: result.status,
            hoursAdded: result.hoursAdded,
            hoursPlayed: result.hoursPlayed,
          });
          if (
            result.status &&
            result.status !== "active" &&
            result.status !== "paused" &&
            entry.input.eventType !== "STOP" &&
            entry.input.eventType !== "DISCARD"
          ) {
            // Server sealed the session on its own (timeout / max duration).
            this.endSession(sessionId, result.status);
          }
        } catch (err) {
          const action = this.classifyError(err, body);

          if (action.kind === "retry") {
            if (action.serverError) {
              entry.serverErrorAttempts += 1;
              if (entry.serverErrorAttempts >= this.maxServerErrorAttempts) {
                this.queue.shift();
                entry.resolve({ delivered: false, reason: "server_error" });
                continue;
              }
            }
            this.scheduleRetry();
            return;
          }

          if (action.kind === "resync") {
            this.nextSequence.set(sessionId, action.nextSequence);
            entry.sequenceNumber = undefined;
            entry.clientNonce = undefined;
            continue;
          }

          if (action.kind === "session_ended") {
            this.endSession(sessionId, action.reason);
            continue;
          }

          // drop: the server rejected this pulse without consuming its sequence number
          this.queue.shift();
          entry.resolve({ delivered: false, reason: action.reason });
        }
      }
    } finally {
      this.draining = false;
    }
  }
}
