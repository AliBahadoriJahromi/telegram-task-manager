import { describe, expect, it } from "vitest";
import { decryptAttachment, encryptAttachment } from "./fileCrypto";

describe("client attachment encryption", () => {
  it("round trips ciphertext with the correct passphrase and rejects a wrong one", async () => {
    const file = new File(["private note"], "note.txt", { type: "text/plain" });
    const encrypted = await encryptAttachment(
      file,
      "correct horse battery staple",
    );
    expect(encrypted.ciphertext.byteLength).toBe(file.size + 16);
    await expect(
      decryptAttachment(
        encrypted.ciphertext,
        "correct horse battery staple",
        encrypted.salt,
        encrypted.iv,
      ),
    ).resolves.toEqual(await file.arrayBuffer());
    await expect(
      decryptAttachment(
        encrypted.ciphertext,
        "wrong passphrase",
        encrypted.salt,
        encrypted.iv,
      ),
    ).rejects.toThrow("Check the passphrase");
  });

  it("uses independent salt and IV values for each encryption", async () => {
    const file = new File(["same contents"], "same.txt", {
      type: "text/plain",
    });
    const first = await encryptAttachment(file, "correct horse battery staple");
    const second = await encryptAttachment(
      file,
      "correct horse battery staple",
    );
    expect(first.salt).not.toBe(second.salt);
    expect(first.iv).not.toBe(second.iv);
  });
});
