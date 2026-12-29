const ITERATIONS = 600_000;
const encoder = new TextEncoder();
const toBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
const fromBase64 = (value: string) =>
  Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt as BufferSource,
      iterations: ITERATIONS,
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptAttachment(file: File, passphrase: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    await file.arrayBuffer(),
  );
  return { ciphertext, salt: toBase64(salt), iv: toBase64(iv) };
}

export async function decryptAttachment(
  ciphertext: ArrayBuffer,
  passphrase: string,
  saltText: string,
  ivText: string,
) {
  try {
    const salt = fromBase64(saltText);
    const iv = fromBase64(ivText);
    if (salt.length !== 16 || iv.length !== 12)
      throw new Error("Invalid encrypted file metadata");
    const key = await deriveKey(passphrase, salt);
    return await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ciphertext,
    );
  } catch {
    throw new Error(
      "Could not decrypt this file. Check the passphrase and try again.",
    );
  }
}
