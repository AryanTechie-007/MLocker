import { describe, it, expect, beforeEach, vi } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { POST as register } from "@/app/api/auth/register/route";
import { PATCH as updateAccount } from "@/app/api/auth/account/route";
import { UsernameSchema, RegisterUserSchema } from "@/lib/domain/validation";

const mockGetUserId = vi.fn<() => Promise<string | null>>();
vi.mock("@/lib/get-user", () => ({
  getUserId: () => mockGetUserId(),
}));

describe("Username registration, update & password change", () => {
  beforeEach(async () => {
    mockGetUserId.mockReset();
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [
            "usera@test.local",
            "userb@test.local",
            "userc@test.local",
            "nyt_ryder@local.mlocker",
            "nyt_ryder_2@local.mlocker",
          ],
        },
      },
    });
  });

  it("validates username format rules and preserves uppercase characters", () => {
    expect(UsernameSchema.safeParse("Aryan_07").data).toBe("Aryan_07");
    expect(UsernameSchema.safeParse("bad@name").success).toBe(false);
    expect(UsernameSchema.safeParse("ab").success).toBe(false);
    expect(UsernameSchema.safeParse("has space").success).toBe(false);
    expect(RegisterUserSchema.safeParse({ email: "a@b.co", password: "secret", username: "" }).success).toBe(true);
  });

  it("registers with username alongside email, username-only, and rejects duplicates", async () => {
    const res1 = await register(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Aryan",
          username: "Aryan_07",
          email: "usera@test.local",
          password: "password123",
        }),
      })
    );
    expect(res1.status).toBe(201);
    const body1 = await res1.json();
    expect(body1.user.username).toBe("Aryan_07");
    expect(body1.user.email).toBe("usera@test.local");

    const resDup = await register(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "aryan_07",
          email: "userb@test.local",
          password: "password123",
        }),
      })
    );
    expect(resDup.status).toBe(400);
    expect((await resDup.json()).code).toBe("USERNAME_EXISTS");

    const resOnlyUser = await register(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "Nyt_Ryder",
          password: "password123",
        }),
      })
    );
    expect(resOnlyUser.status).toBe(201);
    const bodyOnly = await resOnlyUser.json();
    expect(bodyOnly.user.username).toBe("Nyt_Ryder");
    expect(bodyOnly.user.email).toBe("nyt_ryder@local.mlocker");

    const resNoUser = await register(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "userc@test.local",
          password: "password123",
        }),
      })
    );
    expect(resNoUser.status).toBe(201);
    expect((await resNoUser.json()).user.username).toBeNull();
  });

  it("enforces auth and supports changing username and password while keeping user id", async () => {
    mockGetUserId.mockResolvedValueOnce(null);
    const unauth = await updateAccount(
      new Request("http://localhost/api/auth/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "nyt_ryder_2" }),
      })
    );
    expect(unauth.status).toBe(401);

    const reg = await register(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "Nyt_Ryder", password: "oldpassword123" }),
      })
    );
    const { user } = await reg.json();
    mockGetUserId.mockResolvedValue(user.id);

    // Wrong current password rejected
    const badPw = await updateAccount(
      new Request("http://localhost/api/auth/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: "wrongpassword", newPassword: "newpassword456" }),
      })
    );
    expect(badPw.status).toBe(400);
    expect((await badPw.json()).code).toBe("INVALID_PASSWORD");

    // Valid username + password update succeeds and preserves exact user id
    const okRes = await updateAccount(
      new Request("http://localhost/api/auth/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "Nyt_Ryder_2",
          currentPassword: "oldpassword123",
          newPassword: "newpassword456",
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody.user.id).toBe(user.id);
    expect(okBody.user.username).toBe("Nyt_Ryder_2");
    expect(okBody.user.email).toBe("nyt_ryder_2@local.mlocker");
    expect(okBody.passwordChanged).toBe(true);

    const reloaded = await prisma.user.findUnique({ where: { id: user.id } });
    expect(await bcrypt.compare("newpassword456", reloaded!.passwordHash!)).toBe(true);
  });
});
