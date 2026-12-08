# ADR 0404: Device-local fields

- Status: accepted
- Date: 2026-12-08
- Builds on: ADR 0401, ADR 0403

## Context
Most of the garden document is the gardener's and is synced. Two fields describe the device
rather than the garden: `scenery`, the garden on view, and `settings.notifications`, the browser's
notification permission on that device. Taking either from another device would switch the view
under the gardener's hands or claim a permission this browser never granted.

## Decision
- The merge always keeps **local's `scenery` and `settings.notifications`**, whatever the other
  side or the base says.
- They stay in the document (no schema change). The server holds whatever the last pushing device
  had, and every device ignores those values when it merges.
- `changed.remote` ignores them: a result that differs from the server only there is not pushed.
  `withoutDeviceLocal(state)` gives the document without them, for that comparison and for tests.

## Consequences
- `merge(b, b, r) = r` holds apart from these two fields.
- Moving them out of the document (a device store) would be cleaner but needs a schema version;
  not worth it for two values.
