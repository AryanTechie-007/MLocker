import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserId } from "@/lib/get-user";
import { getUserEcosystemPreferences, loadUserMediaForDomain } from "@/lib/db/ecosystem-data";
import { answerLibraryQuery } from "@/lib/domain/assistant";
import { isLoopbackHttpUrl } from "@/lib/domain/ecosystem-prefs";
import {
  unauthorizedResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

const AssistantQuerySchema = z.object({
  query: z.string().trim().min(1).max(500),
});

export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = AssistantQuerySchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const [items, prefs] = await Promise.all([
      loadUserMediaForDomain(userId),
      getUserEcosystemPreferences(userId),
    ]);

    const localAnswer = answerLibraryQuery(parsed.data.query, items);

    // Optional local Ollama loopback call — ONLY when user explicitly opted in
    if (prefs.localAiEnabled && prefs.localAiUrl && isLoopbackHttpUrl(prefs.localAiUrl)) {
      try {
        const endpoint = new URL("/api/generate", prefs.localAiUrl).toString();
        const context = items
          .slice(0, 80)
          .map((i) => `- ${i.title} (${i.mediaType}, ${i.status}, rating:${i.rating ?? "n/a"}, genres:${i.genres.slice(0, 3).join("/")})`)
          .join("\n");
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            model: prefs.localAiModel || "llama3.2",
            stream: false,
            prompt: `You are MLocker's private local library assistant. Answer concisely based ONLY on this library:\n${context}\n\nQuestion: ${parsed.data.query}`,
          }),
        });
        clearTimeout(timer);
        if (res.ok) {
          const data = (await res.json()) as { response?: string };
          if (data.response?.trim()) {
            return NextResponse.json({
              answer: {
                ...localAnswer,
                mode: "local_ollama",
                reply: data.response.trim(),
              },
            });
          }
        }
      } catch {
        // Fall back gracefully to deterministic local rules when Ollama is unreachable
      }
    }

    return NextResponse.json({ answer: localAnswer });
  } catch (err) {
    console.error("POST /api/assistant error:", err);
    return internalErrorResponse("Failed to answer assistant query");
  }
}
