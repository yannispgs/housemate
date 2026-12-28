import { expect, type Page, test } from "@playwright/test";

/**
 * What the policy blocked, page after page. From the event, not the browser's
 * own console messages: a blocked `eval` that the code catches is reported to
 * the server, but leaves nothing in the console.
 */
async function collectViolations(page: Page): Promise<string[]> {
  const violations: string[] = [];
  await page.exposeFunction("noteViolation", (violation: string) => {
    violations.push(violation);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", event => {
      const { noteViolation } = window as unknown as {
        noteViolation: (violation: string) => void;
      };
      noteViolation(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });

  return violations;
}

test("sends the security headers, and a policy the pages comply with", {
  tag: "@critical",
}, async ({ page }) => {
  const violations = await collectViolations(page);
  const response = await page.goto("/");
  const headers = response?.headers() ?? {};

  expect(headers).toMatchObject({
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "reporting-endpoints": 'csp-endpoint="/api/csp-report"',
  });
  expect(headers["x-powered-by"]).toBeUndefined();

  const nonce = /'nonce-([^']+)'/.exec(
    headers["content-security-policy"] ?? "",
  )?.[1];
  const scripts = ((await response?.text()) ?? "").match(/<script\b[^>]*>/gi);

  expect(nonce).toBeTruthy();
  expect(scripts?.length).toBeGreaterThan(0);
  expect(scripts?.every(script => script.includes(`nonce="${nonce}"`))).toBe(
    true,
  );

  for (const path of ["/a-venir", "/inventaire", "/ajouter", "/reglages"]) {
    await page.goto(path);

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }

  expect(violations).toEqual([]);
});

test("the browser reports what the policy blocks", async ({
  page,
  browserName,
}) => {
  // Chromium takes `report-to` over HTTPS only, and then ignores `report-uri`:
  // over HTTP here, it gets the page without the first. The others keep the
  // policy as served.
  await page.route("/", async route => {
    if (browserName !== "chromium") {
      return route.fallback();
    }

    const response = await route.fetch();
    const headers = response.headers();
    await route.fulfill({
      response,
      headers: {
        ...headers,
        "content-security-policy": (
          headers["content-security-policy"] ?? ""
        ).replace("; report-to csp-endpoint", ""),
      },
    });
  });
  await page.goto("/");
  const report = page.waitForRequest("**/api/csp-report");
  await page.evaluate(() => {
    document.body.append(
      Object.assign(new Image(), { src: "https://bloque.invalid/x.png" }),
    );
  });

  expect((await report).method()).toBe("POST");
});

test("answers any report with an empty 204, without a session", async ({
  request,
}) => {
  const bodies = [
    "",
    "{not json",
    "x".repeat(100_000),
    JSON.stringify({
      "csp-report": {
        "document-uri": "http://ailleurs.example/",
        "effective-directive": "img-src",
        "blocked-uri": "https://bloque.example/x.png",
      },
    }),
  ];
  const answers = await Promise.all(
    bodies.map(data => request.post("/api/csp-report", { data })),
  );

  for (const answer of answers) {
    expect(answer.status()).toBe(204);
    expect(await answer.text()).toBe("");
  }
});

test("applies the chosen appearance before the first render", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("housemate:apparence", "sombre"),
  );
  // Without the app's own scripts, only the one written in the page can do it.
  await page.route("**/_next/static/**/*.js", route => route.abort());
  await page.goto("/");

  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
