import { describe, it, expect, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { POST as register } from "@/app/api/auth/register/route";
import { UsernameSchema, RegisterUserSchema } from "@/lib/domain/validation";

describe("Username registration & validation", () => {
  beforeEach(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: ["usera@test.local", "userb@test.local", "userc@test.local"] } },
    });
  });

  it("validates username format rules", () => {
    expect(UsernameSchema.safeParse("Aryan_07").data).toBe("aryan_07");
    expect(UsernameSchema.safeParse("bad@name").success).toBe(false);
    expect(UsernameSchema.safeParse("ab").success).toBe(false);
    expect(UsernameSchema.safeParse("has space").success).toBe(false);
    expect(RegisterUserSchema.safeParse({ email: "a@b.co", password: "secret", username: "" }).success).toBe(true);
  });

  it("registers with username alongside email and rejects duplicate username case-insensitively", async () => {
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
    expect(body1.user.username).toBe("aryan_07");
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
    const bodyDup = await resDup.json();
    expect(bodyDup.code).toBe("USERNAME_EXISTS");

    // Registering username-only (no email) works cleanly and synthesizes local email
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
    expect(bodyOnly.user.username).toBe("nyt_ryder");
    expect(bodyOnly.user.email).toBe("nyt_ryder@local.mlocker");
    await prisma.user.deleteMany({ where: { username: "nyt_ryder" } });

    // Registering without username (legacy email-only caller) still works cleanly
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
    const body3 = await resNoUser.json();
    expect(body3.user.username).toBeNull();
  });
});
