import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/assistant/route";
import { prisma } from "@/lib/prisma";

const mockUserId = vi.fn<() => Promise<string | null>>();
vi.mock("@/lib/get-user", () => ({
  getUserId: () => mockUserId(),
}));

describe("AI Media Librarian /api/assistant security & gating", () => {
  const userId = "lib-v50-user";

  beforeEach(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.user.create({
      data: {
        id: userId,
        email: "libv50@example.com",
        passwordHash: "x",
        ecosystemPreferences: JSON.stringify({ localAiEnabled: false, localAiUrl: "" }),
      },
    });
    mockUserId.mockResolvedValue(userId);
  });

  it("rejects unauthenticated callers with 401", async () => {
    mockUserId.mockResolvedValueOnce(null);
    const getRes = await GET();
    expect(getRes.status).toBe(401);

    mockUserId.mockResolvedValueOnce(null);
    const postRes = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "What did I rewatch?" }),
      })
    );
    expect(postRes.status).toBe(401);
  });

  it("returns 403 OLLAMA_NOT_CONNECTED when Ollama is disabled or non-loopback", async () => {
    const res = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "What did I rewatch?" }),
      })
    );
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("OLLAMA_NOT_CONNECTED");

    await prisma.user.update({
      where: { id: userId },
      data: {
        ecosystemPreferences: JSON.stringify({
          localAiEnabled: true,
          localAiUrl: "http://evil.example.com:11434",
        }),
      },
    });
    const ssrfRes = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "Recap my progress" }),
      })
    );
    expect(ssrfRes.status).toBe(403);
  });

  it("validates conversation history length via Zod", async () => {
    const tooLong = Array.from({ length: 20 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: "hello",
    }));
    const res = await POST(
      new Request("http://localhost/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "Hi", history: tooLong }),
      })
    );
    expect(res.status).toBe(400);
  });
});
