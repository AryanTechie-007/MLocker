import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { getUserEcosystemPreferences, loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import {
  answerLibraryQuery,
  selectRelevantAssistantContext,
} from "@/lib/domain/assistant";
import {
  answerLibrarianQuery,
  formatLibrarianHistoryLine,
  trimConversationHistory,
  type LibrarianItem,
} from "@/lib/domain/librarian";
import { isLoopbackHttpUrl } from "@/lib/domain/ecosystem-prefs";
import {
  unauthorizedResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

function apiError(error: string, code: string, status: number) {
  return NextResponse.json({ error, code }, { status });
}

const AssistantQuerySchema = z.object({
  query: z.string().trim().min(1).max(500),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(600),
      })
    )
    .max(12)
    .optional(),
});

const OLLAMA_TAGS_TIMEOUT_MS = 4000;
const OLLAMA_GENERATE_TIMEOUT_MS = 90_000;

function hasConfiguredOllama(prefs: { localAiEnabled: boolean; localAiUrl: string }): boolean {
  const url = prefs.localAiUrl?.trim() ?? "";
  return Boolean(prefs.localAiEnabled && url && isLoopbackHttpUrl(url));
}

function resolveOllamaModel(raw: string | null | undefined): string {
  return raw?.trim() || "llama3.2";
}

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const prefs = await getUserEcosystemPreferences(userId);
    const model = resolveOllamaModel(prefs.localAiModel);

    if (!hasConfiguredOllama(prefs)) {
      return NextResponse.json({
        enabled: false,
        connected: false,
        url: null,
        model,
        availableModels: [],
        reason: "disabled",
      });
    }

    const endpoint = new URL("/api/tags", prefs.localAiUrl.trim()).toString();
    try {
      const res = await fetch(endpoint, {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(OLLAMA_TAGS_TIMEOUT_MS),
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        return NextResponse.json({
          enabled: true,
          connected: false,
          url: prefs.localAiUrl.trim(),
          model,
          availableModels: [],
          reason: "unreachable",
        });
      }
      const data = (await res.json().catch(() => ({}))) as { models?: Array<{ name?: string }> };
      const availableModels = Array.isArray(data.models)
        ? data.models.map((m) => m?.name).filter((n): n is string => typeof n === "string" && n.trim().length > 0)
        : [];
      return NextResponse.json({
        enabled: true,
        connected: true,
        url: prefs.localAiUrl.trim(),
        model,
        availableModels,
      });
    } catch {
      return NextResponse.json({
        enabled: true,
        connected: false,
        url: prefs.localAiUrl.trim(),
        model,
        availableModels: [],
        reason: "unreachable",
      });
    }
  } catch (err) {
    console.error("GET /api/assistant error:", err);
    return internalErrorResponse("Failed to check Ollama connection status");
  }
}

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = AssistantQuerySchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const prefs = await getUserEcosystemPreferences(userId);
    if (!hasConfiguredOllama(prefs)) {
      return apiError(
        "MLocker Assistant is disabled until a local Ollama server is connected in Settings.",
        "OLLAMA_NOT_CONNECTED",
        403
      );
    }

    const items = await loadUserMediaForDomain(userId);
    const relevantItems = selectRelevantAssistantContext(parsed.data.query, items, 80);
    const relevantIds = relevantItems.map((i) => i.id);

    const [mediaRows, unitCounts, eventCounts, recentNotes] = await Promise.all([
      prisma.userMedia.findMany({
        where: { userId, id: { in: relevantIds } },
        select: { id: true, repeatCount: true },
      }),
      prisma.mediaUnit.groupBy({
        by: ["userMediaId"],
        where: { userId, userMediaId: { in: relevantIds }, deletedAt: null },
        _count: { _all: true },
      }),
      prisma.mediaEvent.groupBy({
        by: ["userMediaId"],
        where: { userId, userMediaId: { in: relevantIds }, deletedAt: null },
        _count: { _all: true },
      }),
      prisma.mediaEvent.findMany({
        where: { userId, userMediaId: { in: relevantIds }, deletedAt: null, note: { not: null } },
        orderBy: { occurredAt: "desc" },
        select: { userMediaId: true, note: true },
        take: 120,
      }),
    ]);

    const repeatMap = new Map(mediaRows.map((r) => [r.id, r.repeatCount]));
    const unitMap = new Map(unitCounts.map((r) => [r.userMediaId, r._count._all]));
    const eventMap = new Map(eventCounts.map((r) => [r.userMediaId, r._count._all]));
    const noteMap = new Map<string, string>();
    for (const n of recentNotes) {
      if (!noteMap.has(n.userMediaId) && n.note?.trim()) {
        noteMap.set(n.userMediaId, n.note.trim());
      }
    }

    const librarianItems: LibrarianItem[] = relevantItems.map((i) => ({
      id: i.id,
      title: i.title,
      mediaType: i.mediaType,
      status: i.status,
      rating: i.rating,
      isFavorite: i.isFavorite,
      genres: i.genres,
      tags: i.tags,
      watchedEpisodes: i.watchedEpisodes ?? 0,
      totalEpisodes: i.totalEpisodes,
      readChapters: i.readChapters ?? 0,
      totalChapters: i.totalChapters,
      hoursPlayed: i.hoursPlayed ?? 0,
      repeatCount: repeatMap.get(i.id) ?? 0,
      unitCount: unitMap.get(i.id) ?? 0,
      eventCount: eventMap.get(i.id) ?? 0,
      lastNote: noteMap.get(i.id) ?? null,
    }));

    const librarianAnswer = answerLibrarianQuery(parsed.data.query, librarianItems);
    const localContext =
      librarianAnswer.intent !== "general"
        ? { mode: "local_rules" as const, reply: librarianAnswer.reply, matches: librarianAnswer.matches }
        : answerLibraryQuery(parsed.data.query, items);

    const endpoint = new URL("/api/generate", prefs.localAiUrl.trim()).toString();
    const context = librarianItems.map(formatLibrarianHistoryLine).join("\n");
    const turns = trimConversationHistory(parsed.data.history, 6);
    const conversationBlock = turns.length
      ? `\nRecent conversation:\n${turns.map((t) => `${t.role === "user" ? "User" : "Librarian"}: ${t.content}`).join("\n")}\n`
      : "";

    const model = resolveOllamaModel(prefs.localAiModel);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OLLAMA_GENERATE_TIMEOUT_MS);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          stream: false,
          prompt: `You are MLocker's private local AI Media Librarian. Answer concisely using ONLY this library and Title-Unit-Event history (repeats, units, events, notes):\n${context}${conversationBlock}\nQuestion: ${parsed.data.query}`,
        }),
      });
      if (!res.ok) {
        return apiError(
          `Ollama returned an error (HTTP ${res.status}). Verify the selected model (${model}) is pulled and running in Settings.`,
          "OLLAMA_UNREACHABLE",
          503
        );
      }
      const data = (await res.json()) as { response?: string };
      const reply = data.response?.trim();
      if (!reply) {
        return apiError(
          "Ollama returned an empty response. Verify the selected model is pulled and running.",
          "OLLAMA_UNREACHABLE",
          503
        );
      }
      return NextResponse.json({
        answer: {
          ...localContext,
          mode: "local_ollama",
          reply,
        },
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
      if (isTimeout) {
        return apiError(
          `Ollama timed out after ${Math.round(OLLAMA_GENERATE_TIMEOUT_MS / 1000)}s. Your model (${model}) may still be loading or running slowly on CPU — try again in a moment.`,
          "OLLAMA_TIMEOUT",
          504
        );
      }
      return apiError(
        "Could not reach the configured local Ollama server. Verify Ollama is running in Settings.",
        "OLLAMA_UNREACHABLE",
        503
      );
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.error("POST /api/assistant error:", err);
    return internalErrorResponse("Failed to answer assistant query");
  }
}
