# Knowledge Core V1

Base: `fix/cat-chat-v1.4-aside`, PR #10. The inspected open PR chain is #1 through #10, each stacked on its predecessor; this change is a separate draft targeting #10's branch. No merge is performed.

## Storage and recovery

Migration 010 is additive. Existing migrations 001-009 are unchanged. `page_revisions` stores original Tiptap JSON and note metadata; `page_trash` marks deletion groups without deleting pages, IDs, hierarchy or uploads. Active Library lookups hide trashed notes. No Ollama calls are involved.

Before an edit, an automatic checkpoint captures the previous persisted state when the last checkpoint is at least five minutes old. This is activity-driven, with no background timer or snapshots of unchanged idle notes. Manual revisions bypass the interval. Identical consecutive states are deduplicated. Retention is at most 30 revisions and 8 MiB per page (the newest individual document is always retained). Repeated saves do not duplicate snapshots. Manual and recovery revisions share the bounded retention policy.

Restore compares `expectedUpdatedAt` inside an immediate SQLite transaction, saves the current state as a recovery revision, then restores content, title, tags and pinned state. It preserves the page ID and current hierarchy. Failed updates roll back the recovery snapshot too. The Library client sends the last acknowledged version on edits and `If-Match` on deletion. Legacy API PATCH/DELETE clients without a version remain supported; they do not receive optimistic conflict protection. Manual revision and revision restoration require a version.

Deleting moves a whole subtree into the trash transactionally. Restoring any member restores its deletion group. If an original parent is unavailable or still in another trash group, the recovered root is placed in the Library root. Permanent deletion requires the exact confirmation `EXCLUIR`, applies only to trashed subtrees, and cascades revision/trash metadata. Uploads are deliberately retained even after permanent deletion because other pages or revisions can reference them.

## Backup compatibility and deployment

JSON backup V7 includes all pages (including trash), revisions, deletion groups and uploads. Versions 1-6 remain importable. Import remains additive and remaps IDs and upload URLs to avoid collisions with existing data; in-place history/trash restoration preserves IDs. Imported historical documents are normalized and metadata ownership is assigned to the destination user. Invalid history or trash metadata rolls back the complete import, including staged files. Existing JSON size limits apply. Larger libraries require a full data-directory backup.

Do not start this version against a personal database before validating a backup. Stop the application, copy the complete data directory including uploads and SQLite sidecars, validate a copy with SQLite integrity/foreign-key checks, and restore it into a temporary directory to verify pages and images. Run migration 010 only on the disposable copy first. This implementation session does not start or migrate the personal database. A rollback to older app code requires the pre-migration backup, since older code rejects an unknown migration history.

## UI and validation

History is in the note details menu. The modal lists revisions, compares current and historical text/metadata and exposes complete Tiptap JSON to inspect formatting and image references. Restore requires confirmation. Trash is beside the Library heading and provides restore and typed permanent deletion confirmation. Existing Dialog, buttons, panels and responsive tokens are reused.

Tests cover retention/deduplication, owner isolation, stale versions, forced transactional rollback, subtree deletion/recovery, attachment retention, V7 round trips, invalid-backup rollback, foreign keys and SQLite integrity. Browser coverage exercises manual history and trash recovery with AI off and mobile overflow checks. All automated servers use temporary data directories.

Validated on 2026-11-22: `npm run typecheck`, `npm test` (114 server + 14 web tests), `npm run build`, and the complete `npm run test:browser` passed. A preceding browser run timed out in the existing RC1 chat navigation test; the sequential full rerun passed including RC1 and Knowledge Core. Playwright Chromium was installed for these checks. No existing migration file or personal database was changed.
