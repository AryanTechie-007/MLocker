import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/get-user";
import { UpdateAccountSchema } from "@/lib/domain/validation";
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
    const parsed = UpdateAccountSchema.safeParse(raw);
    if (!parsed.success) return validationErrorResponse(parsed.error);

    const { username, currentPassword, newPassword } = parsed.data;
    const data: { username?: string | null; email?: string; passwordHash?: string } = {};

    const existing = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, passwordHash: true },
    });
    if (!existing) return unauthorizedResponse();

    if (username !== undefined) {
      if (username) {
        const lowerUsername = username.toLowerCase();
        const taken = await prisma.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "User" WHERE LOWER("username") = ${lowerUsername} AND "id" != ${userId} LIMIT 1
        `;
        if (taken.length > 0) {
          return badRequestResponse("That username is already taken", undefined, "USERNAME_EXISTS");
        }
        // Keep internal placeholder email synced if the account uses a local-only placeholder
        if (existing.email.endsWith("@local.mlocker")) {
          data.email = `${lowerUsername}@local.mlocker`;
        }
      }
      data.username = username;
    }

    if (newPassword) {
      if (!currentPassword || !existing.passwordHash) {
        return badRequestResponse("Current password is required", undefined, "INVALID_PASSWORD");
      }
      const matches = await bcrypt.compare(currentPassword, existing.passwordHash);
      if (!matches) {
        return badRequestResponse("Current password is incorrect", undefined, "INVALID_PASSWORD");
      }
      data.passwordHash = await bcrypt.hash(newPassword, 10);
    }

    if (Object.keys(data).length === 0) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, username: true, email: true },
      });
      return NextResponse.json({ user });
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data,
      select: { id: true, name: true, username: true, email: true },
    });

    // Existing JWT session stays valid because token.id (user.id) is unchanged.
    return NextResponse.json({ user, passwordChanged: Boolean(data.passwordHash) });
  } catch (err) {
    console.error("PATCH /api/auth/account error:", err);
    return internalErrorResponse("Failed to update account");
  }
}
