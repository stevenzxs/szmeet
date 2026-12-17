# Production Client Configuration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ensure production Compose deploys require an external client `config.js` so browser API requests do not default to localhost.

**Architecture:** Add a required `PNM_CLIENT_CONFIG` external path mounted read-only into the API client's static assets directory. Extend preflight validation and regression tests; no secrets or production hostnames are committed.

**Tech Stack:** Docker Compose YAML, Node.js preflight module and `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-16-production-client-config-design.md`

## Global Constraints

- Keep the server image domain-neutral and digest-pinned.
- Keep runtime config and secrets outside the repository.
- Do not change production hosts or application state.
- Mount client config read-only at `/app/client/dist/assets/config.js`.

## Review Focus

- Missing `PNM_CLIENT_CONFIG` must fail preflight; test empty and omitted inputs.
- Compose must mount the supplied client config path read-only at the exact client asset path; assert the template contract.
- Existing required config paths and secret redaction must continue working; run the full deployment preflight tests.

---

### Task 1: Require external client config in production deployment

**Files:**
- Modify: `deploy/production/compose.yaml`
- Modify: `deploy/production/.env.example`
- Modify: `deploy/preflight.mjs`
- Test: `deploy/preflight.test.mjs`

**Interfaces:**
- Consumes: Existing `validateDeploymentConfig` arguments `requiredEnv`, `compose` and `composeFile`.
- Produces: Required runtime input `PNM_CLIENT_CONFIG`; Compose mounts `${PNM_CLIENT_CONFIG:?Set PNM_CLIENT_CONFIG to an external client config.js file}` to `/app/client/dist/assets/config.js:ro`.

- [x] **Step 1: Add failing regression tests**
  - Extend valid preflight fixtures with `PNM_CLIENT_CONFIG`.
  - Add an omitted/empty `PNM_CLIENT_CONFIG` case and assert preflight fails with the required-runtime-input error.
  - Assert `deploy/production/compose.yaml` includes the required interpolation and exact read-only destination.

- [x] **Step 2: Run the focused test and verify failure**
  - Run: `node --test deploy/preflight.test.mjs`
  - Expected: new checks fail because the template and validator do not yet require `PNM_CLIENT_CONFIG`.

- [x] **Step 3: Implement the production contract**
  - Add the read-only mount to the `plugnmeet-api` service in `deploy/production/compose.yaml`.
  - Add `PNM_CLIENT_CONFIG=/etc/plugnmeet/client-config.js` to `deploy/production/.env.example` with a note to create that external file with the public HTTPS server URL.
  - Add `PNM_CLIENT_CONFIG` to the required environment input list in `deploy/preflight.mjs`.

- [x] **Step 4: Run deployment validation tests**
  - Run: `node --test deploy/preflight.test.mjs`
  - Expected: all tests pass, including missing/empty config rejection.
  - Run: `git diff --check`
  - Expected: no whitespace errors.

- [ ] **Step 5: Review the staged diff and commit**
  - Confirm only the four listed deployment files changed for the implementation.
  - Commit as `fix(deploy): require external client config`.
