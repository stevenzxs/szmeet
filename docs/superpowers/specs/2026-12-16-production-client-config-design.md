# Production Client Configuration Design

## Intent

Prevent a production deployment from serving a client whose `config.js` still
points to `http://localhost:8080`, which makes browser login and API requests
fail on users' devices.

## Goals and constraints

- Keep the server image reusable across domains; do not bake a production host
  into the image.
- Mount an externally managed client `config.js` read-only into the API
  container, alongside the externally managed server configuration.
- Make the standard external `.env` example provide the client config path.
- Fail preflight when the client config path is missing.
- Keep credentials and domain-specific runtime values out of the repository.

## Non-goals

- Changing the already-running production host.
- Generating or rewriting the external JavaScript config during deployment.
- Changing login behavior, account credentials, or database state.

## Approaches

1. **External config file mounted by Compose (selected):** supports different
   domains with one digest-pinned image and follows the existing external
   config pattern.
2. Bake a fixed server URL into the image: rejected because one image cannot
   safely serve installations with different hostnames.
3. Rely on auto-downloading a released client at startup: rejected because
   client/server asset compatibility is not guaranteed and has previously
   replaced required portal assets.

## Design

Add `PNM_CLIENT_CONFIG` as a required external Compose interpolation value and
mount its file to `/app/client/dist/assets/config.js` read-only. Document the
file path in `deploy/production/.env.example`. Extend the preflight required
runtime inputs and tests so omission or an empty value fails closed. Operators
provide a JavaScript config whose `serverUrl` is their public HTTPS origin.
