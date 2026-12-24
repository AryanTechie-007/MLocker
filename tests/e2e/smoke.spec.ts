import { test, expect } from "@playwright/test";

/**
 * Smoke suite for MLocker Web/Desktop.
 * Run against a running local dev/test server:
 *   npm i -D @playwright/test && npx playwright install chromium
 *   npx playwright test
 */
test.describe("MLocker smoke checks", () => {
  test("login screen renders username + password only (no email field)", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByText("MLocker").first()).toBeVisible();
    await expect(page.locator('input[type="email"]')).toHaveCount(0);
    await expect(page.locator('input[type="password"]')).toBeVisible();
  });

  test("unauthenticated API endpoints return 401", async ({ request }) => {
    for (const url of [
      "/api/media",
      "/api/media/duplicates",
      "/api/diagnostics",
      "/api/posters?url=https://example.com/a.jpg",
    ]) {
      const res = await request.get(url);
      expect(res.status(), `${url} should reject unauth with 401`).toBe(401);
    }
  });
});
