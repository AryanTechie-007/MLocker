import { NextResponse } from "next/server";
import { hasValidLanBridgeSecret } from "@/lib/device-auth";
import { SYNC_PROTOCOL_VERSION } from "@/lib/domain/sync";
import { unauthorizedResponse } from "@/lib/api-response";

/**
 * GET /api/local-sync/status
 * Minimal LAN discovery health response exposing no user or library data.
 */
export async function GET(req: Request) {
  if (!hasValidLanBridgeSecret(req)) {
    return unauthorizedResponse();
  }
  return NextResponse.json({
    ok: true,
    protocol: SYNC_PROTOCOL_VERSION,
    serverTimeMs: Date.now(),
  });
}
