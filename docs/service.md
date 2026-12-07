# The publishing service

The service is the front door of direct publishing (ADR-0143). It is a Cloudflare Worker at
`registry.actus-lang.org`, built from this repository (`src/service/`). It never builds an
archive and never writes the storage. It proves who publishes and opens a pull request in
`actus-lang/registry-index` as its GitHub App; the check `verify`, the merge queue and the job
`publish` do the rest as they do for a pull request by hand.

## What it does

| Request | What happens |
| --- | --- |
| `GET /v1/login` | No authentication. Answers `200 {"github_client_id": "<id>"}`, the public client id of the registry GitHub App, which `actus login` needs to start the device flow. Answers 503 `LOGIN_NOT_CONFIGURED` if the variable `GITHUB_CLIENT_ID` is missing or empty. |
| `POST /v1/sessions` | `actus login` sends a GitHub user token (device flow). The service reads the numeric account id from GitHub and answers with a registry token of its own: 32 random bytes, valid 90 days. Only its SHA-256 is stored, in D1. |
| `DELETE /v1/sessions` | `actus logout` revokes the registry token. |
| `POST /v1/publications` | The body is the index line and the provenance record. The sender is a registry token, or the OpenID Connect token of a GitHub Actions workflow ([the publish action](publish-from-github-actions.md)). The service checks the form, that the version is new, the publisher, the source binding, the rate limit (10 per hour, 50 per day per account) and that no pull request for the version is open. Then it opens the pull request, puts it in the merge queue (auto-merge) and answers 202 with its number. |
| `GET /v1/publications/<number>` | The state (`checking`, `refused`, `merging`, `publishing`, `published`, `failed`), the address (the archive when published, else the pull request) and the findings of the check. |

The pull request body ends with the line `Publisher: github:<account id>` (a registry token) or
`Publisher: github-workflow:<repository id>` (a workflow). `verify` takes the publisher from it for
a pull request of the App, so the App must be configured in the verify workflow (below).

If the service is down nothing published is lost: a publication by pull request by hand keeps
working, and a publication the service accepted and could not finish is a pull request that a
maintainer can merge or close.

## Set-up (the owner)

Nothing here has been done yet. Do it once, in this order.

### 1. The GitHub App

Create it under the organisation `actus-lang` (Settings, Developer settings, GitHub Apps):

- Name: `actus-registry`. Its bot login is `actus-registry[bot]`.
- Repository permissions: **Contents: Read and write** and **Pull requests: Read and write**, and
  nothing else (Metadata: Read-only is always on). No organisation or account permission. The
  status endpoint also reads the check `verify` and the run of `publish`; `registry-index` is a
  public repository, where GitHub answers those reads without a further permission. If the
  repository were private, the App would need **Checks: Read-only** and **Actions: Read-only**.
- **Enable Device Flow** (Optional features). No webhook: untick Active.
- Where it can be installed: only on this account.

Then install it on **only** `actus-lang/registry-index`. Note the App id (the settings page) and the
installation id (the number at the end of the installation's URL).

Generate a private key; GitHub downloads `app.pem`. Convert it to PKCS#8, the form the Worker
reads (`BEGIN PRIVATE KEY`; the GitHub file is `BEGIN RSA PRIVATE KEY`):

```sh
openssl pkcs8 -topk8 -nocrypt -in app.pem -out app-pkcs8.pem
```

Keep `app.pem` and `app-pkcs8.pem` out of every repository; delete them after the next step.

### 2. The database

```sh
npx wrangler d1 create actus-registry
```

Copy the `database_id` it prints into `wrangler.toml`. Then create the tables:

```sh
npx wrangler d1 execute actus-registry --remote --file=src/service/schema.sql
```

### 3. The secrets

Each command asks for the value:

```sh
npx wrangler secret put GITHUB_APP_ID
npx wrangler secret put GITHUB_APP_INSTALLATION_ID
npx wrangler secret put GITHUB_APP_PRIVATE_KEY   # paste the whole of app-pkcs8.pem
```

The variables `INDEX_REPOSITORY`, `OIDC_AUDIENCE` and `GITHUB_CLIENT_ID` (the public client id of the App, shown on its settings page) are in `wrangler.toml` (they are not secrets).

### 4. Deploy

```sh
npm ci
npx wrangler deploy
```

`wrangler.toml` runs `npm run bundle:worker` first and deploys `dist/worker.mjs`. The bundle is
built on each deploy and is not committed (`/dist/` is ignored), unlike the action bundles in
`actions/*/dist/`, which GitHub runs as they are and which CI compares with the source.

### 5. The host

Add the zone `actus-lang.org` to Cloudflare if it is not there, uncomment the `routes` line of
`wrangler.toml` (`registry.actus-lang.org` as a custom domain) and deploy again. The host
`packages.actus-lang.org` stays the bucket's; the service does not use it. (The Worker no longer
has a `PACKAGES_BASE_URL` binding: the status endpoint builds the download address from the `dl`
template of `config.json` on `main`.) The `service` field of `config.json` of the index
repository names the service for compilers (ADR-0143 [P3]).

### 6. The index repository

- Turn on the **merge queue** for `main` with the required check `verify`, and enable **Allow
  auto-merge** in the repository settings. The App asks for auto-merge on each pull request; a
  repository without these answers `AUTO_MERGE_FAILED` and leaves the pull request open.
- The App has no bypass of the branch rules and no storage key.
- Set the repository **variable** (not a secret) `REGISTRY_APP_LOGIN` to `actus-registry[bot]`.
  The verify workflow passes it to the action:

  ```yaml
  registry-app-login: ${{ vars.REGISTRY_APP_LOGIN }}
  ```

  (see `docs/registry-index/workflows/verify.yml`). The action reads the author, its type
  and the body of the pull request from the event (`pull_request.user.login`, `.type`,
  `.body`), and in the merge queue from the API. A pull request whose author has that login and the
  type `Bot` takes its publisher from the last line of its body (`PUBLISHER_LINE_INVALID` when it is
  missing or in another form); any other author is judged by who it is.
- Move the pinned commit of `actus-lang/registry/actions/verify` to a release that has the input.

### 7. Check it

`npx wrangler tail` shows one JSON line per request (account id, package, version, outcome; no
token). Publish a test version as in step 5 of ADR-0143.
