import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { RegisterUserSchema } from "@/lib/domain/validation";
import {
  badRequestResponse,
  validationErrorResponse,
  internalErrorResponse,
} from "@/lib/api-response";

export async function POST(req: Request) {
  try {
    const rawBody = await req.json().catch(() => null);
    const parseResult = RegisterUserSchema.safeParse(rawBody);

    if (!parseResult.success) {
      return validationErrorResponse(parseResult.error);
    }

    const { name, username, email, password } = parseResult.data;
    const displayUsername = username ? username.trim() : null;
    const lowerUsername = displayUsername ? displayUsername.toLowerCase() : null;
    const normalizedEmail = email
      ? email.toLowerCase().trim()
      : `${lowerUsername}@local.mlocker`;

    if (displayUsername && lowerUsername) {
      const existingByUsername = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "User" WHERE LOWER("username") = ${lowerUsername} LIMIT 1
      `;
      if (existingByUsername.length > 0) {
        return badRequestResponse("That username is already taken", undefined, "USERNAME_EXISTS");
      }
    }

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      return badRequestResponse(
        email ? "User already exists with this email" : "That username is already taken",
        undefined,
        email ? "USER_EXISTS" : "USERNAME_EXISTS"
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        name: name ? name.trim() : null,
        username: displayUsername,
        email: normalizedEmail,
        passwordHash,
      },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        image: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    console.error("Registration error:", error);
    return internalErrorResponse("An unexpected error occurred during registration");
  }
}
