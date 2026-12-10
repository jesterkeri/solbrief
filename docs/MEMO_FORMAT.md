# Sol Brief maintainer memo format

A maintainer update is one devnet transaction carrying one SPL Memo instruction, signed through Mobile Wallet Adapter.

    solbrief:v1:<eventId>:<status>

- `eventId`: 1 to 64 characters from `A-Z a-z 0-9 _ -` (no `:` or `/`). Backend event ids follow `<prefix>_<32 hex>` with prefix `pm`, `lw`, `bt`, `jb` or `sdk`.
- `status`: one of `planned_migration` ("Planned migration"), `investigating` ("Investigating"), `not_us` ("Not us").
- Anything else (other prefix or version, extra fields, unknown status) is ignored.

The app builds it in `app/src/features/brief/memo/solbrief-memo.ts`. The backend memo watcher must parse with the same rules and must also check that the transaction signer is the registered maintainer of the event's workspace before attaching the update.
