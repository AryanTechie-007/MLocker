import { prisma } from "@/lib/prisma";
import { getMobileSyncAuth } from "@/lib/device-auth";
import { subscribeSyncChanged } from "@/lib/sync-events";
import { unauthorizedResponse } from "@/lib/api-response";

export const dynamic = "force-dynamic";

/**
 * GET /api/local-sync/events
 * Server-Sent Events stream for paired Android LAN clients so Desktop edits
 * wake the mobile sync loop within milliseconds.
 */
export async function GET(req: Request) {
  const auth = await getMobileSyncAuth(req);
  if (!auth) return unauthorizedResponse();

  const encoder = new TextEncoder();
  const url = new URL(req.url);
  const sinceCursor = Number(url.searchParams.get("cursor") ?? "0") || 0;

  let closed = false;
  let lastNotifiedCursor = sinceCursor;

  const stream = new ReadableStream({
    async start(controller) {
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

      const checkPending = async () => {
        if (closed) return;
        try {
          const latest = await prisma.syncChange.findFirst({
            where: {
              userId: auth.userId,
              id: { gt: lastNotifiedCursor },
              OR: [{ origin: null }, { origin: { not: auth.deviceId } }],
            },
            orderBy: { id: "desc" },
            select: { id: true },
          });
          if (latest && latest.id > lastNotifiedCursor) {
            lastNotifiedCursor = latest.id;
            send("changes", {
              cursor: latest.id,
              serverTimeMs: Date.now(),
            });
          }
        } catch {
          // Non-fatal check failure
        }
      };

      send("ready", { serverTimeMs: Date.now() });
      await checkPending();

      const unsubscribe = subscribeSyncChanged(auth.userId, (evt) => {
        if (evt.deviceId !== auth.deviceId) {
          void checkPending();
        }
      });

      const pollTimer = setInterval(() => {
        void checkPending();
      }, 1500);

      const keepAliveTimer = setInterval(() => {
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
        clearInterval(pollTimer);
        clearInterval(keepAliveTimer);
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
