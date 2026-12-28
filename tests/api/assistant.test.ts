import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { getUserIdMock, getPrefsMock, loadMediaMock } = vi.hoisted(() => ({
  getUserIdMock: vi.fn(),
  getPrefsMock: vi.fn(),
  loadMediaMock: vi.fn(),
}));

vi.mock("@/lib/get-user", () => ({
  getUserId: getUserIdMock,
}));

vi.mock("@/lib/db/ecosystem-data", () => ({
  getUserEcosystemPreferences: getPrefsMock,
  loadUserMediaForDomain: loadMediaMock,
}));

import { GET, POST } from "@/app/api/assistant/route";

describe("/api/assistant Ollama gating", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    loadMediaMock.mockResolvedValue([
      {
        id: "m1",
        mediaType: "movie",
        title: "Interstellar",
        posterUrl: null,
        year: 2014,
        genres: ["Science Fiction"],
        overview: "Space travel",
        status: "completed",
        rating: 9,
        review: null,
        isFavorite: true,
        totalEpisodes: null,
        watchedEpisodes: null,
        totalChapters: null,
        readChapters: null,
        hoursPlayed: null,
        tags: [],
        startDate: null,
        endDate: null,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ]);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("rejects unauthenticated GET and POST requests with 401", async () => {
    getUserIdMock.mockResolvedValue(null);
    const g = await GET();
    expect(g.status).toBe(401);
    const p = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "hello" }),
      })
    );
    expect(p.status).toBe(401);
  });

  it("reports disabled and returns 403 when Ollama is not enabled", async () => {
    getUserIdMock.mockResolvedValue("u1");
    getPrefsMock.mockResolvedValue({
      localAiEnabled: false,
      localAiUrl: "http://127.0.0.1:11434",
      localAiModel: "llama3.2",
    });

    const g = await GET();
    expect(g.status).toBe(200);
    expect(await g.json()).toMatchObject({
      enabled: false,
      connected: false,
      reason: "disabled",
    });

    const p = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "Check duplicates" }),
      })
    );
    expect(p.status).toBe(403);
    expect(await p.json()).toMatchObject({ code: "OLLAMA_NOT_CONNECTED" });
    expect(loadMediaMock).not.toHaveBeenCalled();
  });

  it("rejects non-loopback URLs stored in preferences", async () => {
    getUserIdMock.mockResolvedValue("u1");
    getPrefsMock.mockResolvedValue({
      localAiEnabled: true,
      localAiUrl: "https://evil.example.com",
      localAiModel: "llama3.2",
    });

    const g = await GET();
    expect(await g.json()).toMatchObject({ enabled: false, connected: false, reason: "disabled" });

    const p = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "Check duplicates" }),
      })
    );
    expect(p.status).toBe(403);
  });

  it("returns 503 instead of falling back to offline rules when Ollama is unreachable", async () => {
    getUserIdMock.mockResolvedValue("u1");
    getPrefsMock.mockResolvedValue({
      localAiEnabled: true,
      localAiUrl: "http://127.0.0.1:11434",
      localAiModel: "llama3.2",
    });
    global.fetch = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));

    const g = await GET();
    expect(await g.json()).toMatchObject({ enabled: true, connected: false, reason: "unreachable" });

    const p = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "What should I watch?" }),
      })
    );
    expect(p.status).toBe(503);
    expect(await p.json()).toMatchObject({ code: "OLLAMA_UNREACHABLE" });
  });

  it("reports connected and returns local_ollama response when Ollama is reachable", async () => {
    getUserIdMock.mockResolvedValue("u1");
    getPrefsMock.mockResolvedValue({
      localAiEnabled: true,
      localAiUrl: "http://127.0.0.1:11434",
      localAiModel: "llama3.2",
    });
    global.fetch = vi.fn().mockImplementation(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/api/tags")) {
        return new Response(JSON.stringify({ models: [{ name: "llama3.2:latest" }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ response: "Try rewatching Interstellar!" }), { status: 200 });
    });

    const g = await GET();
    expect(await g.json()).toMatchObject({
      enabled: true,
      connected: true,
      availableModels: ["llama3.2:latest"],
    });

    const p = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "Recommend something" }),
      })
    );
    expect(p.status).toBe(200);
    const body = await p.json();
    expect(body.answer.mode).toBe("local_ollama");
    expect(body.answer.reply).toBe("Try rewatching Interstellar!");
  });

  it("returns 504 OLLAMA_TIMEOUT instead of OLLAMA_UNREACHABLE when generation aborts on timeout", async () => {
    getUserIdMock.mockResolvedValue("u1");
    getPrefsMock.mockResolvedValue({
      localAiEnabled: true,
      localAiUrl: "http://127.0.0.1:11434",
      localAiModel: "qwen2.5:1.5b",
    });
    const abortErr = new Error("This operation was aborted");
    abortErr.name = "AbortError";
    global.fetch = vi.fn().mockRejectedValue(abortErr);

    const p = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "What was my last watch?" }),
      })
    );
    expect(p.status).toBe(504);
    expect(await p.json()).toMatchObject({
      code: "OLLAMA_TIMEOUT",
    });
  });

  it("reports HTTP status and model name when Ollama returns a non-OK response", async () => {
    getUserIdMock.mockResolvedValue("u1");
    getPrefsMock.mockResolvedValue({
      localAiEnabled: true,
      localAiUrl: "http://127.0.0.1:11434",
      localAiModel: "  qwen2.5:1.5b  ",
    });
    global.fetch = vi.fn().mockResolvedValue(new Response("model not found", { status: 404 }));

    const p = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "Hello" }),
      })
    );
    expect(p.status).toBe(503);
    const body = await p.json();
    expect(body.code).toBe("OLLAMA_UNREACHABLE");
    expect(body.error).toContain("HTTP 404");
    expect(body.error).toContain("qwen2.5:1.5b");
  });
});
