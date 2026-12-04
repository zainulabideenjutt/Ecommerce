import { mkdirSync, rmdirSync, statSync } from "node:fs";
import { expect, type Locator, type Page, type Request, type Response } from "@playwright/test";

const SETTINGS_LOCK = "test-results/.settings-e2e-lock";

export function uniqueSuffix(projectName: string): string {
  const safe = projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 8);
  return `${safe}${Date.now().toString(36).slice(-6)}${Math.random().toString(36).slice(2, 5)}`;
}

export function randomPkPhone(): string {
  const sevenDigits = String(1_000_000 + Math.floor(Math.random() * 8_999_999));
  return `0300${sevenDigits}`;
}

export function toPlus92(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("92") && digits.length === 12) return `+${digits}`;
  if (digits.startsWith("03") && digits.length === 11) return `+92${digits.slice(1)}`;
  return phone;
}

export function visibleButton(page: Page, name: string | RegExp): Locator {
  return page.getByRole("button", { name, exact: typeof name === "string" }).locator("visible=true").first();
}

export async function assertNoOverflow(page: Page, label?: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, label ? `Horizontal overflow on ${label}` : "Horizontal overflow").toBe(0);
}

export async function assertImagesLoaded(page: Page): Promise<void> {
  // Lazy images below the fold have not started loading yet, so load each visible one first;
  // a missing or broken file still ends with naturalWidth 0.
  const broken = await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll("img")).filter((img) => {
      const style = window.getComputedStyle(img);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const rect = img.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    await Promise.all(
      imgs.map((img) => {
        img.loading = "eager";
        if (img.complete) return Promise.resolve();
        return new Promise<void>((resolve) => {
          const done = () => resolve();
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
          setTimeout(done, 10_000);
        });
      }),
    );
    return imgs
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.currentSrc || img.getAttribute("src") || "<missing-src>");
  });
  expect(broken, `Broken images found: ${broken.join(", ")}`).toEqual([]);
}

export async function assertMinTapTarget(locator: Locator, minPx = 44): Promise<void> {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, "Expected visible element to have a bounding box").not.toBeNull();
  if (box) {
    expect(box.width, `Tap target width ${box.width}px < ${minPx}px`).toBeGreaterThanOrEqual(minPx);
    expect(box.height, `Tap target height ${box.height}px < ${minPx}px`).toBeGreaterThanOrEqual(minPx);
  }
}

export interface ErrorCollectorOptions {
  allowStatus?: (res: Response) => boolean;
  allowRequestFailed?: (req: Request) => boolean;
}

export interface ErrorCollector {
  pageErrors: string[];
  consoleErrors: string[];
  failedRequests: string[];
  httpErrors: string[];
  assertClean: () => void;
}

export function attachErrorCollectors(
  page: Page,
  opts: ErrorCollectorOptions = {},
): ErrorCollector {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  const httpErrors: string[] = [];

  page.on("pageerror", (err) => {
    // React 19.3 dev builds only: its performance track times server components and can compute a negative
    // start for vinext's PageInvoker. Not thrown by production builds and not caused by app code.
    if (/^Failed to execute 'measure' on 'Performance': .*cannot have a negative time stamp\.$/.test(err.message)) return;
    pageErrors.push(err.message);
  });

  page.on("console", (msg) => {
    // Chrome repeats every HTTP >= 400 as "Failed to load resource"; the response listener below
    // already records those with their URL and honours allowStatus.
    if (msg.type() === "error" && !msg.text().startsWith("Failed to load resource")) {
      consoleErrors.push(msg.text());
    }
  });

  page.on("requestfailed", (req) => {
    if (opts.allowRequestFailed?.(req)) return;
    const failure = req.failure()?.errorText ?? "failed";
    if (failure.includes("ERR_ABORTED")) return;
    failedRequests.push(`${req.method()} ${req.url()} (${failure})`);
  });

  page.on("response", (res) => {
    const status = res.status();
    if (status < 400) return;
    if (opts.allowStatus?.(res)) return;
    const url = res.url();
    if (!url.startsWith("http://localhost:3000") && !url.startsWith("http://127.0.0.1:3000")) {
      return;
    }
    httpErrors.push(`${status} ${res.request().method()} ${url}`);
  });

  return {
    pageErrors,
    consoleErrors,
    failedRequests,
    httpErrors,
    assertClean: () => {
      expect(pageErrors, "Uncaught page errors").toEqual([]);
      expect(consoleErrors, "Console errors").toEqual([]);
      expect(failedRequests, "Failed network requests").toEqual([]);
      expect(httpErrors, "Unexpected HTTP >=400 responses").toEqual([]);
    },
  };
}

/**
 * Serializes global store/delivery/payment settings mutations across parallel Playwright
 * projects (`*-settings`). Matches `tests/e2e/settings.spec.ts` lock path.
 */
export async function withSettingsLock<T>(fn: () => Promise<T>): Promise<T> {
  mkdirSync("test-results", { recursive: true });
  for (;;) {
    try {
      mkdirSync(SETTINGS_LOCK);
      break;
    } catch {
      try {
        if (Date.now() - statSync(SETTINGS_LOCK).mtimeMs > 120_000) {
          rmdirSync(SETTINGS_LOCK);
        }
      } catch {
        /* lock released concurrently */
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  try {
    return await fn();
  } finally {
    rmdirSync(SETTINGS_LOCK);
  }
}
