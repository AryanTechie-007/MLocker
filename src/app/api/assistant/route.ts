import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserId } from "@/lib/get-user";
import { getUserEcosystemPreferences, loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import {
  answerLibraryQuery,
  formatAssistantContextLine,
  selectRelevantAssistantContext,
} from "@/lib/domain/assistant";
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
});

function hasConfiguredOllama(prefs: { localAiEnabled: boolean; localAiUrl: string }): boolean {
  const url = prefs.localAiUrl?.trim() ?? "";
  return Boolean(prefs.localAiEnabled && url && isLoopbackHttpUrl(url));
}

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const prefs = await getUserEcosystemPreferences(userId);
    const model = prefs.localAiModel || "llama3.2";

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
        signal: AbortSignal.timeout(2500),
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
    const localContext = answerLibraryQuery(parsed.data.query, items);

    const endpoint = new URL("/api/generate", prefs.localAiUrl.trim()).toString();
    const relevantItems = selectRelevantAssistantContext(parsed.data.query, items, 80);
    const context = relevantItems.map(formatAssistantContextLine).join("\n");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: prefs.localAiModel || "llama3.2",
          stream: false,
          prompt: `You are MLocker's private local library assistant. Answer concisely based ONLY on this library:\n${context}\n\nQuestion: ${parsed.data.query}`,
        }),
      });
      if (!res.ok) {
        return apiError(
          "Could not reach the configured local Ollama server. Verify Ollama is running in Settings.",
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
    } catch {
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
