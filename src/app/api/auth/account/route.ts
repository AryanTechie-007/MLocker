import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { UpdateUsernameSchema } from "@/lib/domain/validation";
import {
  unauthorizedResponse,
  badRequestResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, username: true, email: true },
    });
    return NextResponse.json({ user });
  } catch (err) {
    console.error("GET /api/auth/account error:", err);
    return internalErrorResponse("Failed to fetch account details");
  }
}

export async function PATCH(req: Request) {
  try {
    const userId = await getUserId();
    if (!userId) return unauthorizedResponse();

    const raw = await req.json().catch(() => null);
    const parsed = UpdateUsernameSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const nextUsername = parsed.data.username;
    if (nextUsername) {
      const taken = await prisma.user.findFirst({
        where: { username: nextUsername, id: { not: userId } },
        select: { id: true },
      });
      if (taken) {
        return badRequestResponse("That username is already taken", undefined, "USERNAME_EXISTS");
      }
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: { username: nextUsername },
      select: { id: true, name: true, username: true, email: true },
    });

    return NextResponse.json({ user });
  } catch (err) {
    console.error("PATCH /api/auth/account error:", err);
    return internalErrorResponse("Failed to update username");
  }
}
