import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserId } from "@/lib/get-user";
import { getUserEcosystemPreferences } from "@/lib/db/ecosystem-data";
import { loadUserLibraryGraph } from "@/lib/db/library-graph-data";
import {
  answerLibraryQuery,
  selectRelevantAssistantContext,
} from "@/lib/domain/assistant";
import {
  answerLibrarianQuery,
  trimConversationHistory,
} from "@/lib/domain/librarian";
import {
  buildOllamaPrompt,
  buildOllamaSystemPrompt,
  selectGroundedMatches,
} from "@/lib/domain/assistant-grounding";
import { retrieveRelevantSubgraph } from "@/lib/domain/library-graph";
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

    const { items, groundedItems: allGroundedItems, graphInput, graph } =
      await loadUserLibraryGraph(userId);
    const relevantItems = selectRelevantAssistantContext(parsed.data.query, items, 40);
    const relevantGroundedIds = new Set(relevantItems.map((i) => i.id));
    const relevantGroundedItems = allGroundedItems.filter((i) => relevantGroundedIds.has(i.id));

    const subgraph = retrieveRelevantSubgraph(graph, graphInput, parsed.data.query, 12);

    const librarianAnswer = answerLibrarianQuery(parsed.data.query, allGroundedItems);
    const fallbackLocal =
      librarianAnswer.intent !== "general"
        ? { mode: "local_rules" as const, reply: librarianAnswer.reply, matches: librarianAnswer.matches }
        : answerLibraryQuery(parsed.data.query, items);
    const groundedMatches = selectGroundedMatches(
      parsed.data.query,
      allGroundedItems,
      fallbackLocal.matches
    );
    const localContext = { ...fallbackLocal, matches: groundedMatches };

    const endpoint = new URL("/api/generate", prefs.localAiUrl.trim()).toString();
    const turns = trimConversationHistory(parsed.data.history, 4);
    const system = buildOllamaSystemPrompt();
    const prompt = buildOllamaPrompt({
      query: parsed.data.query,
      allItems: allGroundedItems,
      relevantItems: relevantGroundedItems,
      history: turns,
      graphFacts: subgraph.factLines,
    });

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
          system,
          prompt,
          options: { temperature: 0.1 },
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
          graphMeta: {
            nodesConsulted: subgraph.nodesConsulted,
            edgesTraversed: subgraph.edgesTraversed,
            sourcesUsed: subgraph.sourcesUsed,
            totalNodes: graph.stats.nodeCount,
            totalEdges: graph.stats.edgeCount,
          },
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
