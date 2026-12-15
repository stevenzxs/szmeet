---
name: szmeet-deploy-help
description: Use whenever the user asks to build, release, publish, or Docker-deploy SZMeet/Plug-N-Meet, including checking a release workflow or upgrading a named server. Covers GitHub Actions release-szmeet.yml and Docker Compose production deployment. Never deploy after release without explicit target-specific confirmation; use ssh-mcp-server only for remote operations.
---

# SZMeet Build, Release and Docker Deployment

## Scope and repository facts

- Repository: `stevenzxs/plugNmeet` (verify the current GitHub remote before dispatching).
- Release workflow: `.github/workflows/release-szmeet.yml`, manual dispatch on `main` only.
- Version source: root `VERSION`; `deploy/version-ledger.json` records allocated release versions/run IDs.
- Production deployment template: `deploy/production/compose.yaml`; do not use `deploy/dev/compose.yaml` for production.
- Release images: `ghcr.io/<owner>/<repo>/server` and `/recorder`; use immutable digests from the successful workflow run/Release metadata. Configure `PNM_PLATFORM` for the target architecture (default `linux/amd64`).

## Build and release

1. Check repository remote, current branch, clean/expected worktree, and workflow availability. Do not dispatch from an unverified repository.
2. Use GitHub Actions MCP to dispatch `release-szmeet.yml` on `main` exactly once. Do not substitute a ref or trigger a duplicate run.
3. Capture the returned run ID and URL. Monitor that exact run to a terminal state. The `release` job must succeed; an individual build job is not proof of release completion.
4. Verify the GitHub Release exists and record the version, release commit, attached Compose/metadata files, both published image digests, tags, and supported platforms. If any component or digest is missing, report failure precisely and do not claim release success.
5. A successful release does not authorize deployment. Ask whether the user wants deployment unless they already explicitly requested it with a target.

## Docker Compose deployment — explicit authorization required

All remote actions use `ssh-mcp-server`; never use local `ssh`, `scp`, `systemctl`, shell SSH clients, or scripts that connect remotely. Never ask the user to paste secrets.

1. If no SSH profile is named, call `ssh_monitor` with `action: "list"` and ask the user to select one. Never guess based on host similarity.
2. For a selected profile not tested in this task, call `ssh_monitor` with `action: "test"` first. Continue only for `ready`; stop for other states.
3. Read-only inspect the chosen host and determine the existing Compose directory/file, target service names, current image references, and external runtime config paths. If the deployment layout is absent or ambiguous, stop and ask.
4. Before any mutation, show and obtain confirmation of profile/host, Compose path, services, release version, and exact digest-pinned image references. Do not infer confirmation from the release request.
5. Verify both image digests are pullable on the selected target. Never silently fall back to a mutable tag. If the digest is unavailable, stop and report; do not edit Compose or restart services.
6. Back up the Compose file to a version-specific path. Change only the confirmed image references, preserve external config/secrets and named volumes, validate with `docker compose config`, then pull and recreate only the required services (`--no-deps` when safe for the deployment). Use `ssh_exec` with `detach: true` for slow operations and follow the returned job; do not wait by sleeping/polling locally.
7. Verify container state, configured digest, health endpoint and startup logs. Report backup path and verification evidence. On failure, preserve/restore the previous Compose configuration and verify old containers remain running; never report an unverifiable deployment as successful.

## Safety and failure handling

- No server mutation without target-specific confirmation.
- Keep `.env`, server/recorder config, credentials and application data external to images and Release assets.
- `deploy/preflight.mjs` is local validation only; it never connects to or changes a server.
- A failed build, release job, connection test, pull, Compose validation, recreation or health check is a stop/report condition. Do not automatically retry releases or switch hosts.
- Monitoring/alerting, backups, capacity testing, upstream automation and failure drills are outside this MVP skill.
