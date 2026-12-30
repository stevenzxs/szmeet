# Complete Meeting Discussion Download Implementation Plan

> **For agentic workers:** Execute inline task-by-task using `executing-plans` and `test-driven-development`.

**Goal:** Preserve complete available final transcription in both Markdown downloads, including when analysis exceeds its input budget.

**Architecture:** Capture an ordered live snapshot and keep its literal bodies apart from the existing normalized analysis input. History renders and caches one definitive document; older cached documents use verified archived text or an explicit missing marker. Both providers keep their existing short-input behavior.

**Tech Stack:** Go, GORM, Redis, JetStream, MariaDB 12.3, Fiber.

**Spec:** [UI PR #84 v1.15](https://github.com/stevenzxs/szmeet/pull/84), download requirements and Owner-approved implementation dispatch.

## Global Constraints

- Exact `## 讨论内容：` between `参会` and `## 讨论要点：`; original ordered final text can exceed 32 KiB and 10,000 Chinese characters.
- Above the 32 KiB analysis budget, skip provider invocation entirely and mark why analysis was not generated. Keep every analysis heading and all transcript text.
- Keep routes, roles, response metadata, empty-state behavior, and provider failure semantics at supported analysis lengths. Keep UI PR #84's separate footer copy out of this download-only change.
- No real meetings, deployment, release, or merge. Open a review PR against `main`.

## Review Focus

- Markdown-like original lines, repeated speech, Unicode and significant whitespace stay literal.
- Pending pre-cutoff tail arrives after request starts; same-time post-cutoff final is excluded.
- Old ready caches remain immutable and never consult mutable entries to reconstruct a missing snapshot.
- Archive reread with a fresh service and no provider succeeds and remains stable after late entries.
- Existing MariaDB columns accept more than a `TEXT` payload and rollback does not require a schema change.

### Task 1: Live snapshot and common rendering

- [ ] Extend the synthetic live integration in `pkg/models/insights_meeting_summary_integration_test.go` with over 10,000 Chinese characters and over 32,768 UTF-8 bytes, exact section equality, pending tail, later excluded final and zero provider calls. Run it against disposable JetStream and Redis; expect the old size error.
- [ ] Update `transcriptSnapshot` in `insights_meeting_snapshot.go` to retain literal rows and a bounded normalized provider input; preserve admission cutoff/order and meaningful no-transcript guard. Extend `meetingMinutesRenderInput` and its renderer to render literal text and over-budget reason. Route in-meeting analysis through the existing extractor only within budget. Run existing controller/model tests and the new fixture.

### Task 2: Frozen history and old-document adapter

- [ ] Add a >32 KiB/>10,000-Chinese-character synthetic history case that persists entries, runs the archive job, rereads with a fresh service and verifies complete ordered output, unchanged legacy archive and zero provider calls; exercise the HTTP history contract for old ready caches with and without archived originals. Run before implementing and confirm expected failures.
- [ ] Update `insights_meeting_minutes_jobs.go` to build or adapt the new section using the same renderer. Render it into existing `minutes_content` (`LONGTEXT`) atomically when publishing ready. Preserve original `content`; adapt old ready caches on read without overwriting them. Include the controller's no-service ready fallback. Test legacy, ready, no-source, retry and unsupported states.
- [ ] Verify actual MariaDB `information_schema` column types and exact persistence above 65,535 bytes using a disposable schema with the production GORM definitions. No DDL/backfill is needed if existing `LONGTEXT` is confirmed; older versions continue to read the existing Markdown field.

### Task 3: Verification and review handoff

- [ ] Update the backend contract and delivery evidence with test commands, fixture boundaries, and pending review items. Run Go tests/build and repository validation. Review the diff; commit task changes and open a PR against latest `main`.
