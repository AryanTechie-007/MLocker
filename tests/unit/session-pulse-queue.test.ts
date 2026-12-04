import { describe, it, expect, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import {
  PulseQueue,
  classifyHeartbeatError,
  type HeartbeatBody,
  type PulseInput,
  type SendResult,
} from "@/lib/session-pulse-queue";

function pulse(overrides: Partial<PulseInput> = {}): PulseInput {
  return {
    sessionId: "s1",
    userMediaId: "m1",
    eventType: "HEARTBEAT",
    durationSeconds: 15,
    isFocused: true,
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

/** Manual scheduler so retry timing is deterministic. */
function manualScheduler() {
  const pending: Array<{ fn: () => void; ms: number }> = [];
  return {
    pending,
    schedule: (fn: () => void, ms: number) => {
      const job = { fn, ms };
      pending.push(job);
      return () => {
        const i = pending.indexOf(job);
        if (i >= 0) pending.splice(i, 1);
      };
    },
    runNext: async () => {
      const job = pending.shift();
      job?.fn();
      await flush();
    },
  };
}

async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

let nonceCounter = 0;
const createNonce = () => `n${++nonceCounter}`;

const networkError = () =>
  new ApiError("Network connection failed.", { isNetworkError: true });
const conflict = (code: string, details?: unknown) =>
  new ApiError(code, { status: 409, code, details });

describe("PulseQueue: ordered, loss-free heartbeat delivery", () => {
  it("sends pulses in order with consecutive sequence numbers", async () => {
    const sent: HeartbeatBody[] = [];
    const q = new PulseQueue({
      createNonce,
      send: async (b) => {
        sent.push(b);
        return { status: "active", activeSeconds: 15 * sent.length };
      },
    });
    q.startSession("s1", 0);

    const results = await Promise.all([q.enqueue(pulse()), q.enqueue(pulse()), q.enqueue(pulse({ eventType: "STOP" }))]);

    expect(sent.map((b) => b.sequenceNumber)).toEqual([1, 2, 3]);
    expect(sent.map((b) => b.eventType)).toEqual(["HEARTBEAT", "HEARTBEAT", "STOP"]);
    expect(results.every((r) => r.delivered)).toBe(true);
    expect(results[2].activeSeconds).toBe(45);
  });

  it("delivers a STOP queued behind an in-flight heartbeat (the old tracker dropped it)", async () => {
    let release!: (r: SendResult) => void;
    const sent: HeartbeatBody[] = [];
    const q = new PulseQueue({
      createNonce,
      send: (b) => {
        sent.push(b);
        if (b.eventType === "HEARTBEAT") {
          return new Promise<SendResult>((resolve) => (release = resolve));
        }
        return Promise.resolve({ status: "completed", activeSeconds: 27 });
      },
    });
    q.startSession("s1");

    const hb = q.enqueue(pulse());
    const stop = q.enqueue(pulse({ eventType: "STOP", durationSeconds: 12 }));
    await flush();
    expect(sent).toHaveLength(1); // STOP waits its turn

    release({ status: "active", activeSeconds: 15 });
    const [hbResult, stopResult] = await Promise.all([hb, stop]);

    expect(hbResult.delivered).toBe(true);
    expect(stopResult).toMatchObject({ delivered: true, activeSeconds: 27 });
    expect(sent[1]).toMatchObject({ eventType: "STOP", sequenceNumber: 2, durationSeconds: 12 });
  });

  it("retries network failures with backoff, reusing the same sequence number and nonce", async () => {
    const sched = manualScheduler();
    const sent: HeartbeatBody[] = [];
    let failures = 2;
    const q = new PulseQueue({
      createNonce,
      schedule: sched.schedule,
      initialRetryMs: 1000,
      maxRetryMs: 30000,
      send: async (b) => {
        sent.push(b);
        if (failures-- > 0) throw networkError();
        return { status: "active" };
      },
    });
    q.startSession("s1");

    const result = q.enqueue(pulse());
    await flush();
    expect(sched.pending.map((j) => j.ms)).toEqual([1000]);

    await sched.runNext();
    expect(sched.pending.map((j) => j.ms)).toEqual([2000]);

    await sched.runNext();
    expect(await result).toMatchObject({ delivered: true });

    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((b) => b.sequenceNumber))).toEqual(new Set([1]));
    expect(new Set(sent.map((b) => b.clientNonce)).size).toBe(1);
  });

  it("does not spin while offline: only one retry timer is ever scheduled", async () => {
    const sched = manualScheduler();
    const send = vi.fn(async () => {
      throw networkError();
    });
    const q = new PulseQueue({ createNonce, schedule: sched.schedule, send });
    q.startSession("s1");

    void q.enqueue(pulse());
    void q.enqueue(pulse());
    void q.enqueue(pulse());
    await flush();

    expect(send).toHaveBeenCalledTimes(1);
    expect(sched.pending).toHaveLength(1);
  });

  it("caps the backoff delay", async () => {
    const sched = manualScheduler();
    const q = new PulseQueue({
      createNonce,
      schedule: sched.schedule,
      initialRetryMs: 1000,
      maxRetryMs: 4000,
      send: async () => {
        throw networkError();
      },
    });
    q.startSession("s1");
    void q.enqueue(pulse());
    await flush();

    const delays: number[] = [];
    for (let i = 0; i < 5; i++) {
      delays.push(sched.pending[0].ms);
      await sched.runNext();
    }
    expect(delays).toEqual([1000, 2000, 4000, 4000, 4000]);
  });

  it("retryNow sends immediately and resets the backoff", async () => {
    const sched = manualScheduler();
    let online = false;
    const q = new PulseQueue({
      createNonce,
      schedule: sched.schedule,
      send: async () => {
        if (!online) throw networkError();
        return { status: "active" };
      },
    });
    q.startSession("s1");
    const result = q.enqueue(pulse());
    await flush();

    online = true;
    q.retryNow();
    expect(await result).toMatchObject({ delivered: true });
    expect(sched.pending).toHaveLength(0);
  });

  it("resyncs on SEQUENCE_GAP and resends with the expected number", async () => {
    const sent: HeartbeatBody[] = [];
    const q = new PulseQueue({
      createNonce,
      send: async (b) => {
        sent.push(b);
        if (b.sequenceNumber === 5) throw conflict("SEQUENCE_GAP", { expectedSequence: 3 });
        return { status: "active" };
      },
    });
    q.startSession("s1", 4);

    expect(await q.enqueue(pulse())).toMatchObject({ delivered: true });
    expect(sent.map((b) => b.sequenceNumber)).toEqual([5, 3]);
    expect(sent[0].clientNonce).not.toBe(sent[1].clientNonce);
    expect(q.peekNextSequence("s1")).toBe(4);
  });

  it("resyncs on STALE_SEQUENCE using the server's current sequence", async () => {
    const sent: HeartbeatBody[] = [];
    const q = new PulseQueue({
      createNonce,
      send: async (b) => {
        sent.push(b);
        if (b.sequenceNumber === 1) throw conflict("STALE_SEQUENCE", { currentSequence: 7 });
        return { status: "active" };
      },
    });
    q.startSession("s1", 0);

    await q.enqueue(pulse());
    expect(sent.map((b) => b.sequenceNumber)).toEqual([1, 8]);
  });

  it("a dropped (400) pulse does not leave a sequence gap for the next pulse", async () => {
    const sent: HeartbeatBody[] = [];
    const q = new PulseQueue({
      createNonce,
      send: async (b) => {
        sent.push(b);
        if (sent.length === 1) {
          throw new ApiError("Bad", { status: 400, code: "VALIDATION_ERROR" });
        }
        return { status: "active" };
      },
    });
    q.startSession("s1");

    const first = await q.enqueue(pulse());
    const second = await q.enqueue(pulse());

    expect(first).toMatchObject({ delivered: false, reason: "VALIDATION_ERROR" });
    expect(second.delivered).toBe(true);
    expect(sent.map((b) => b.sequenceNumber)).toEqual([1, 1]);
  });

  it("ends the session on SESSION_SEALED and drops only that session's pulses", async () => {
    const onSessionEnded = vi.fn();
    const sent: HeartbeatBody[] = [];
    const q = new PulseQueue({
      createNonce,
      onSessionEnded,
      send: async (b) => {
        sent.push(b);
        if (b.sessionId === "s1") throw conflict("SESSION_SEALED");
        return { status: "active" };
      },
    });
    q.startSession("s1");
    q.startSession("s2");

    const [a, b, c] = await Promise.all([
      q.enqueue(pulse()),
      q.enqueue(pulse({ eventType: "STOP" })),
      q.enqueue(pulse({ sessionId: "s2" })),
    ]);

    expect(onSessionEnded).toHaveBeenCalledWith("s1", "sealed");
    expect(a).toMatchObject({ delivered: false, reason: "sealed" });
    expect(b).toMatchObject({ delivered: false, reason: "sealed" });
    expect(c.delivered).toBe(true);
    expect(sent.filter((x) => x.sessionId === "s1")).toHaveLength(1);
  });

  it("reports a server-side seal (e.g. max duration) returned on a successful heartbeat", async () => {
    const onSessionEnded = vi.fn();
    const q = new PulseQueue({
      createNonce,
      onSessionEnded,
      send: async () => ({ status: "completed", activeSeconds: 43200 }),
    });
    q.startSession("s1");
    await q.enqueue(pulse());
    expect(onSessionEnded).toHaveBeenCalledWith("s1", "completed");
  });

  it("does not report a seal for the user's own STOP", async () => {
    const onSessionEnded = vi.fn();
    const q = new PulseQueue({
      createNonce,
      onSessionEnded,
      send: async () => ({ status: "completed", activeSeconds: 30 }),
    });
    q.startSession("s1");
    await q.enqueue(pulse({ eventType: "STOP" }));
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it("gives up on a pulse after repeated JSON 5xx errors and moves on", async () => {
    const sched = manualScheduler();
    const sent: HeartbeatBody[] = [];
    const q = new PulseQueue({
      createNonce,
      schedule: sched.schedule,
      maxServerErrorAttempts: 2,
      send: async (b) => {
        sent.push(b);
        if (b.eventType === "HEARTBEAT") {
          throw new ApiError("boom", { status: 500, code: "INTERNAL_ERROR" });
        }
        return { status: "completed" };
      },
    });
    q.startSession("s1");

    const hb = q.enqueue(pulse());
    const stop = q.enqueue(pulse({ eventType: "STOP" }));
    await flush();
    await sched.runNext();

    expect(await hb).toMatchObject({ delivered: false, reason: "server_error" });
    expect(await stop).toMatchObject({ delivered: true });
  });

  it("dispose resolves remaining pulses as undelivered and cancels retries", async () => {
    const sched = manualScheduler();
    const q = new PulseQueue({
      createNonce,
      schedule: sched.schedule,
      send: async () => {
        throw networkError();
      },
    });
    q.startSession("s1");
    const result = q.enqueue(pulse());
    await flush();

    q.dispose();
    expect(await result).toMatchObject({ delivered: false, reason: "disposed" });
    expect(sched.pending).toHaveLength(0);
    expect(await q.enqueue(pulse())).toMatchObject({ delivered: false });
  });
});

describe("classifyHeartbeatError", () => {
  const body: HeartbeatBody = { ...pulse(), sequenceNumber: 4, clientNonce: "x" };

  it.each([
    [networkError(), "retry"],
    [new ApiError("html", { status: 502, isNonJsonError: true }), "retry"],
    [new ApiError("x", { status: 401, code: "UNAUTHORIZED" }), "session_ended"],
    [new ApiError("x", { status: 404, code: "NOT_FOUND" }), "session_ended"],
    [conflict("SESSION_SEALED"), "session_ended"],
    [conflict("CONCURRENCY_CONFLICT"), "retry"],
    [conflict("NONCE_COLLISION"), "resync"],
    [new ApiError("x", { status: 400, code: "VALIDATION_ERROR" }), "drop"],
    [new Error("weird"), "retry"],
  ])("classifies %s as %s", (err, kind) => {
    expect(classifyHeartbeatError(err, body).kind).toBe(kind);
  });

  it("NONCE_COLLISION moves past the colliding sequence number", () => {
    expect(classifyHeartbeatError(conflict("NONCE_COLLISION"), body)).toEqual({
      kind: "resync",
      nextSequence: 5,
    });
  });
});
