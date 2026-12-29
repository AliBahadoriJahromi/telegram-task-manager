import { describe, expect, it } from "vitest";
import { verifyTelegramInitData } from "./telegram";

const encoder = new TextEncoder();
async function signedData(
  token: string,
  date: number,
  user = { id: 123, first_name: "A" },
  reversedKeyOrder = false,
): Promise<string> {
  const params = new URLSearchParams({
    auth_date: String(date),
    user: JSON.stringify(user),
  });
  const data = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(reversedKeyOrder ? "WebAppData" : token),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const secret = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(reversedKeyOrder ? token : "WebAppData"),
  );
  const signKey = await crypto.subtle.importKey(
    "raw",
    secret,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const hash = new Uint8Array(
    await crypto.subtle.sign("HMAC", signKey, encoder.encode(data)),
  );
  return `${params.toString()}&hash=${Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

describe("Telegram initData verification", () => {
  it("accepts an independent fixed HMAC-SHA256 fixture", async () => {
    // Generated with Node's node:crypto Hmac API from Telegram's documented
    // derivation; this fixture does not call the verifier's WebCrypto code.
    const fixture =
      "auth_date=1760000000&query_id=AAEAAExample&user=%7B%22id%22%3A123456789%2C%22first_name%22%3A%22Ada%22%2C%22username%22%3A%22ada%22%2C%22language_code%22%3A%22en%22%7D&hash=b6a033218170b00e393bdd6040531a06af7062eff3f370e99c3b5bf962324dec";
    await expect(
      verifyTelegramInitData(
        fixture,
        "123456:AAFakeTokenForUnitTest",
        1_760_000_010,
      ),
    ).resolves.toMatchObject({ id: 123456789, first_name: "Ada" });
  });
  it("accepts fresh data signed with the bot token", async () => {
    const data = await signedData("secret-token", 1_000);
    await expect(
      verifyTelegramInitData(data, "secret-token", 1_010),
    ).resolves.toMatchObject({ id: 123 });
  });
  it("rejects a tampered signature", async () => {
    const data = await signedData("secret-token", 1_000);
    await expect(
      verifyTelegramInitData(data.replace("A", "B"), "secret-token", 1_010),
    ).resolves.toBeNull();
  });
  it("rejects the old reversed HMAC derivation", async () => {
    const data = await signedData("secret-token", 1_000, undefined, true);
    await expect(
      verifyTelegramInitData(data, "secret-token", 1_010),
    ).resolves.toBeNull();
  });
  it("rejects expired authentication data", async () => {
    const data = await signedData("secret-token", 1_000);
    await expect(
      verifyTelegramInitData(data, "secret-token", 90_000),
    ).resolves.toBeNull();
  });
});
