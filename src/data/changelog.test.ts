import { describe, expect, it } from "vitest";
import {
  CHANGELOG_ENTRIES,
  LAST_SEEN_VERSION_KEY,
  cleanBulletLine,
  compareVersions,
  getChangelogForVersion,
  getLocalizedEntry,
  markVersionSeen,
  normalizeVersion,
  parseRemoteReleaseNotes,
  shouldShowWhatsNew,
} from "./changelog";

class MemoryStorage implements Pick<Storage, "getItem" | "setItem"> {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

describe("Bilingual changelog language filtering", () => {
  it("returns strictly English or strictly Persian items for bundled entries", () => {
    const entry = getChangelogForVersion("1.4.0");
    const en = getLocalizedEntry(entry, "en");
    const fa = getLocalizedEntry(entry, "fa");

    expect(en.features.length).toBeGreaterThan(0);
    expect(fa.features.length).toBeGreaterThan(0);
    expect(en.features.every((line) => !/[\u0600-\u06FF]/.test(line))).toBe(true);
    expect(fa.features.every((line) => /[\u0600-\u06FF]/.test(line))).toBe(true);
    expect(en.fixes.every((line) => !/[\u0600-\u06FF]/.test(line))).toBe(true);
    expect(fa.fixes.every((line) => /[\u0600-\u06FF]/.test(line))).toBe(true);
  });

  it("extracts only the active language from bilingual marker notes emitted by publish.py", () => {
    const raw = [
      "<!-- lang:en -->",
      "### Cloud Sync & Faster Routing",
      "#### New Features",
      "- Added real-time cloud diagram sync.",
      "#### Bug Fixes & Improvements",
      "- Fixed orthogonal wire jump overlap.",
      "",
      "<!-- lang:fa -->",
      "### همگام‌سازی ابری و مسیریابی سریع‌تر",
      "#### ویژگی‌های جدید",
      "- افزودن همگام‌سازی زنده ابری برای دیاگرام‌ها.",
      "#### رفع باگ‌ها و بهبودها",
      "- رفع تداخل پل تقاطع کابل‌های عمودی.",
    ].join("\n");

    const en = parseRemoteReleaseNotes(raw, "1.5.0", "en");
    expect(en.title).toBe("Cloud Sync & Faster Routing");
    expect(en.features).toEqual(["Added real-time cloud diagram sync."]);
    expect(en.fixes).toEqual(["Fixed orthogonal wire jump overlap."]);

    const fa = parseRemoteReleaseNotes(raw, "1.5.0", "fa");
    expect(fa.title).toBe("همگام‌سازی ابری و مسیریابی سریع‌تر");
    expect(fa.features).toEqual(["افزودن همگام‌سازی زنده ابری برای دیاگرام‌ها."]);
    expect(fa.fixes).toEqual(["رفع تداخل پل تقاطع کابل‌های عمودی."]);
  });

  it("parses structured JSON notes_i18n payloads cleanly per language", () => {
    const payload = JSON.stringify({
      notes_i18n: {
        en: { title: "Release 2.0", features: ["New rack engine"], fixes: ["Fixed zoom"] },
        fa: { title: "نسخه ۲.۰", features: ["موتور جدید رک"], fixes: ["رفع خطای زوم"] },
      },
    });

    expect(parseRemoteReleaseNotes(payload, "2.0.0", "en").features).toEqual(["New rack engine"]);
    expect(parseRemoteReleaseNotes(payload, "2.0.0", "fa").features).toEqual(["موتور جدید رک"]);
    expect(parseRemoteReleaseNotes(payload, "2.0.0", "fa").fixes).toEqual(["رفع خطای زوم"]);
  });

  it("strips raw git commit noise and filters mixed-language bullet lists strictly", () => {
    const mixedRaw = [
      "Merge pull request #42 from thaarfknight-star/feat/x",
      "Co-authored-by: bot <bot@users.noreply.github.com>",
      "- a1b2c3d feat(ui): Added cleaner toolbar icons",
      "- بهبود سرعت رندر بوم در پروژه‌های بزرگ",
      "- fix: Resolved PNG export transparency issue",
    ].join("\n");

    const en = parseRemoteReleaseNotes(mixedRaw, "9.9.0", "en");
    expect(en.features).toEqual([
      "Added cleaner toolbar icons",
      "Resolved PNG export transparency issue",
    ]);
    expect(en.features.every((l) => !/[\u0600-\u06FF]/.test(l))).toBe(true);

    const fa = parseRemoteReleaseNotes(mixedRaw, "9.9.0", "fa");
    expect(fa.features).toEqual(["بهبود سرعت رندر بوم در پروژه‌های بزرگ"]);
    expect(fa.features.every((l) => /[\u0600-\u06FF]/.test(l))).toBe(true);
  });

  it("falls back to bundled Persian entry when remote notes are English-only for a known version", () => {
    const fa = parseRemoteReleaseNotes("- Only English bullet", "1.3.0", "fa");
    const bundled = CHANGELOG_ENTRIES.find((e) => e.version === "1.3.0")!;
    expect(fa.features).toEqual(bundled.features.fa);
  });

  it("cleans markdown bold, backticks, and conventional commit prefixes", () => {
    expect(cleanBulletLine("- **feat(core):** Added `routing`")).toBe("Added routing");
    expect(cleanBulletLine("- a1b2c3d fix(ui): Crisp borders")).toBe("Crisp borders");
  });
});

describe("Version-seen tracking logic", () => {
  it("normalizes and compares semantic versions accurately", () => {
    expect(normalizeVersion("v1.4.0")).toBe("1.4.0");
    expect(normalizeVersion("۱.۴.۰")).toBe("1.4.0");
    expect(compareVersions("1.4.0", "1.3.9")).toBe(1);
    expect(compareVersions("1.4.0", "1.4.0")).toBe(0);
    expect(compareVersions("1.3.0", "1.4.0")).toBe(-1);
  });

  it("shows modal on first launch, hides after dismiss, and re-shows only on upgrade", () => {
    const store = new MemoryStorage();

    expect(shouldShowWhatsNew("1.4.0", store)).toBe(true);

    markVersionSeen("1.4.0", store);
    expect(store.getItem(LAST_SEEN_VERSION_KEY)).toBe("1.4.0");
    expect(shouldShowWhatsNew("1.4.0", store)).toBe(false);
    expect(shouldShowWhatsNew("1.3.0", store)).toBe(false);

    expect(shouldShowWhatsNew("1.5.0", store)).toBe(true);
    markVersionSeen("1.5.0", store);
    expect(shouldShowWhatsNew("1.5.0", store)).toBe(false);
  });
});
