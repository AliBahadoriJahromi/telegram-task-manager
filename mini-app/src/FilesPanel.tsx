import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { decryptAttachment, encryptAttachment } from "./fileCrypto";
import { localizeText, t, type Locale } from "../../src/i18n";
type Attachment = {
  id: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  storage_provider: string;
  created_at: string;
};
export function FilesPanel({
  taskId,
  projectId,
  locale = "fa",
}: {
  taskId?: string;
  projectId?: string;
  locale?: Locale;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [previewUrl, setPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const parentKey = taskId ? "taskId" : "projectId";
  const parentId = taskId ?? projectId ?? "";
  const refresh = useCallback(async () => {
    if (!parentId) return;
    try {
      setFiles(
        (
          await api<{ attachments: Attachment[] }>(
            `/api/attachments?${parentKey}=${encodeURIComponent(parentId)}`,
          )
        ).attachments,
      );
    } catch (e) {
      setError(localizeText(locale, String(e)));
    }
  }, [parentId, parentKey]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const auth = window.Telegram?.WebApp?.initData;
  return (
    <section className="settings-card">
      <strong>{t(locale, "Attachments")}</strong>
      <label className="field-label">
        {t(locale, "File passphrase (not saved)")}
      </label>
      <input
        type="password"
        autoComplete="new-password"
        value={passphrase}
        onChange={(e) => setPassphrase(e.target.value)}
        placeholder={t(locale, "Use the same passphrase for your files")}
      />
      <label className="field-label">
        {t(locale, "Confirm passphrase for upload")}
      </label>
      <input
        type="password"
        autoComplete="new-password"
        value={confirmPassphrase}
        onChange={(e) => setConfirmPassphrase(e.target.value)}
        placeholder={t(locale, "Re-enter before encrypting a new file")}
      />
      <input
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.txt,.csv,.doc,.docx"
        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
      />
      <button
        className="primary-button"
        disabled={
          !file ||
          busy ||
          !parentId ||
          passphrase.length < 12 ||
          confirmPassphrase !== passphrase
        }
        onClick={async () => {
          if (!file) return;
          setBusy(true);
          setError("");
          try {
            if (file.size > 10485760)
              throw new Error(t(locale, "Maximum file size is 10 MiB."));
            const encrypted = await encryptAttachment(file, passphrase);
            const form = new FormData();
            form.append(
              "file",
              new Blob([encrypted.ciphertext], {
                type: "application/octet-stream",
              }),
              "encrypted.bin",
            );
            form.append(parentKey, parentId);
            form.append("cryptoVersion", "1");
            form.append("salt", encrypted.salt);
            form.append("iv", encrypted.iv);
            form.append("plainSize", String(file.size));
            form.append("fileName", file.name);
            form.append("contentType", file.type);
            const r = await fetch("/api/attachments", {
              method: "POST",
              headers: auth ? { "X-Telegram-Init-Data": auth } : {},
              body: form,
            });
            if (!r.ok)
              throw new Error(
                ((await r.json()) as { error?: string }).error ??
                  t(locale, "Upload failed"),
              );
            setFile(null);
            setConfirmPassphrase("");
            await refresh();
          } catch (e) {
            setError(localizeText(locale, String(e)));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? t(locale, "Uploading…") : t(locale, "Upload attachment")}
      </button>
      {files.map((item) => (
        <div className="list-row" key={item.id}>
          <span>
            {item.file_name}
            <small className="muted">
              {" "}
              · {Math.ceil(item.size_bytes / 1024)} KB
            </small>
          </span>
          <button
            className="text-button"
            onClick={async () => {
              try {
                const response = await fetch(`/api/attachments/${item.id}`, {
                  headers: auth ? { "X-Telegram-Init-Data": auth } : {},
                });
                if (item.storage_provider !== "telegram")
                  throw new Error(
                    t(
                      locale,
                      "Legacy file data is still in the previous storage. Restore that storage, download it, then upload it again here.",
                    ),
                  );
                if (!response.ok) throw new Error(t(locale, "Download failed"));
                const salt = response.headers.get("X-File-Crypto-Salt");
                const iv = response.headers.get("X-File-Crypto-IV");
                const filename = decodeURIComponent(
                  response.headers.get("X-File-Name") ?? item.file_name,
                );
                const type =
                  response.headers.get("X-File-Content-Type") ??
                  item.content_type;
                if (!salt || !iv)
                  throw new Error(
                    t(locale, "Encrypted file metadata is missing."),
                  );
                const plaintext = await decryptAttachment(
                  await response.arrayBuffer(),
                  passphrase,
                  salt,
                  iv,
                );
                const blob = new Blob([plaintext], { type });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = filename;
                a.click();
                URL.revokeObjectURL(url);
              } catch (e) {
                setError(localizeText(locale, String(e)));
              }
            }}
          >
            {t(locale, "Download")}
          </button>
          {item.content_type.startsWith("image/") && (
            <button
              className="text-button"
              onClick={async () => {
                try {
                  const r = await fetch(`/api/attachments/${item.id}`, {
                    headers: auth ? { "X-Telegram-Init-Data": auth } : {},
                  });
                  if (!r.ok) throw new Error(t(locale, "Preview failed"));
                  if (previewUrl) URL.revokeObjectURL(previewUrl);
                  const salt = r.headers.get("X-File-Crypto-Salt");
                  const iv = r.headers.get("X-File-Crypto-IV");
                  if (!salt || !iv)
                    throw new Error(
                      t(locale, "Encrypted file metadata is missing."),
                    );
                  const plaintext = await decryptAttachment(
                    await r.arrayBuffer(),
                    passphrase,
                    salt,
                    iv,
                  );
                  setPreviewUrl(
                    URL.createObjectURL(
                      new Blob([plaintext], { type: item.content_type }),
                    ),
                  );
                } catch (e) {
                  setError(localizeText(locale, String(e)));
                }
              }}
            >
              {t(locale, "Preview")}
            </button>
          )}
          <button
            className="text-button"
            onClick={async () => {
              if (
                !window.confirm(
                  localizeText(locale, `Delete “${item.file_name}”?`),
                )
              )
                return;
              const r = await fetch(`/api/attachments/${item.id}`, {
                method: "DELETE",
                headers: auth ? { "X-Telegram-Init-Data": auth } : {},
              });
              if (r.ok) await refresh();
              else {
                const body = (await r.json().catch(() => ({}))) as {
                  error?: string;
                };
                setError(localizeText(locale, body.error ?? "Delete failed"));
              }
            }}
          >
            {t(locale, "Delete")}
          </button>
        </div>
      ))}
      {previewUrl && (
        <div className="attachment-preview">
          <button
            className="text-button"
            onClick={() => {
              URL.revokeObjectURL(previewUrl);
              setPreviewUrl("");
            }}
          >
            {t(locale, "Close preview")}
          </button>
          <img src={previewUrl} alt={t(locale, "Attachment preview")} />
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <p className="muted tiny">{t(locale, "Maximum 10 MiB per file.")}</p>
      <p className="muted tiny">
        {t(
          locale,
          "Files are encrypted in this Mini App before upload. A passphrase shorter than 12 characters is not accepted. Losing it makes files unrecoverable.",
        )}
      </p>
    </section>
  );
}
