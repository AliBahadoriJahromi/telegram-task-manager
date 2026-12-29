# Security

- Telegram `initData` must be HMAC-verified server-side and rejected when stale.
- Webhook secret tokens must be validated before parsing updates.
- Every repository query for a user-owned object must include the authenticated user ID.
- Use bound SQL parameters; never interpolate user text into SQL.
- Store only client-encrypted attachment ciphertext in the private Telegram channel and validate file ownership before proxy reads or deletes.
- Do not log tokens, initData, file contents, or private task text.
- Account export and deletion must be authenticated and user-scoped.

The initial schema uses composite user-scoped foreign keys for task/category/project/note relations. Service-level validation remains required for authorization and invariants.
