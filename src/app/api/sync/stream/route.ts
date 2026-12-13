import { getUserId } from "@/lib/get-user";
import { subscribeSyncChanged } from "@/lib/sync-events";
import { unauthorizedResponse } from "@/lib/api-response";

export const dynamic = "force-dynamic";

/**
 * GET /api/sync/stream
 * Authenticated loopback SSE stream notifying Desktop UI pages immediately when
 * a paired Android phone or Syncthing folder updates the local database.
 */
export async function GET(req: Request) {
  const userId = await getUserId();
  if (!userId) return unauthorizedResponse();

  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream({
    start(controller) {
      const send = (eventName: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          closed = true;
        }
      };

      send("ready", { at: Date.now() });

      const unsubscribe = subscribeSyncChanged(userId, (evt) => {
        if (evt.source === "lan" || evt.source === "folder") {
          send("sync_updated", evt);
        }
      });

      const keepAlive = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          closed = true;
        }
      }, 25 * 1000);

      req.signal.addEventListener("abort", () => {
        closed = true;
        unsubscribe();
        clearInterval(keepAlive);
        try {
          controller.close();
        } catch {}
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
