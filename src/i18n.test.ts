import { describe, expect, it } from "vitest";
import { localizeText, normalizeLocale, t } from "./i18n";

describe("localization", () => {
  it("defaults missing and unsupported stored locales to Persian", () => {
    expect(normalizeLocale(undefined)).toBe("fa");
    expect(normalizeLocale("legacy-value")).toBe("fa");
    expect(t(normalizeLocale(undefined), "Settings")).toBe("تنظیمات");
  });
  it("supports English and safe Persian fallback for missing keys", () => {
    expect(t("en", "Settings")).toBe("Settings");
    expect(t("fa", "a missing translation")).toBe("ترجمه در دسترس نیست");
  });
  it("localizes dynamic task messages while preserving user content", () => {
    expect(localizeText("fa", "Task saved: Buy milk")).toBe(
      "کار ذخیره شد: Buy milk",
    );
  });
});
