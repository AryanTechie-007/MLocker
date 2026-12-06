import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import {
  TrackingPreferencesSchema,
  TrackingToggleSchema,
} from "@/lib/domain/validation";
import { getTrackingPreferences } from "@/lib/db/tracking-preferences";
import {
  unauthorizedResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

/**
 * GET /api/tracking/toggle
 * Retrieves the current user's tracking preferences.
 */
export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) {
      return unauthorizedResponse();
    }

    const trackingPreferences = await getTrackingPreferences(prisma, userId);
    return NextResponse.json({ trackingPreferences });
  } catch (error) {
    console.error("GET /api/tracking/toggle error:", error);
    return internalErrorResponse("Failed to fetch preferences");
  }
}

/**
 * POST /api/tracking/toggle
 * Updates tracking preferences persisted in User.trackingPreferences.
 *
 * - enabled: false blocks new tracked sessions (manual entries still work).
 * - autoAccumulateGameHours: a finished game session adds its time to
 *   hoursPlayed on the server instead of asking.
 */
export async function POST(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) {
      return unauthorizedResponse();
    }

    const rawBody = await req.json().catch(() => null);
    const parseResult = TrackingToggleSchema.safeParse(rawBody);
    if (!parseResult.success) {
      return validationErrorResponse(parseResult.error);
    }

    const current = await getTrackingPreferences(prisma, userId);
    const patch = Object.fromEntries(
      Object.entries(parseResult.data).filter(([, v]) => v !== undefined)
    );
    const validated = TrackingPreferencesSchema.parse({ ...current, ...patch });

    await prisma.user.update({
      where: { id: userId },
      data: { trackingPreferences: JSON.stringify(validated) },
    });

    return NextResponse.json({ trackingPreferences: validated });
  } catch (error) {
    console.error("POST /api/tracking/toggle error:", error);
    return internalErrorResponse("Failed to update preferences");
  }
}
