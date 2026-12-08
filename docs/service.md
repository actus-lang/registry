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
| `POST /v1/yanks` | Yank a published version, or take the yank back (ADR-0145 [Y2]). Registry token only. See [Yanking](#yanking) below. Answers 202 with the number of the pull request, like a publication. |
| `GET /v1/publications/<number>` | The state (`checking`, `refused`, `merging`, `publishing`, `published`, `failed`), the address (the archive when published, else the pull request) and the findings of the check. It answers for the pull request of a yank too; see [Yanking](#yanking). |

The pull request body ends with the line `Publisher: github:<account id>` (a registry token) or
`Publisher: github-workflow:<repository id>` (a workflow). `verify` takes the publisher from it for
a pull request of the App, so the App must be configured in the verify workflow (below).

## Yanking

`POST /v1/yanks` (ADR-0145 [Y2]) takes `{"name": "<owner>/<name>", "version": "<version>",
"yanked": true}`, with `false` to take a yank back, and optionally `"reason": "<text>"` of at most
500 characters. The sender must be a registry token (`actus login`). The token of a GitHub Actions
workflow is refused with `NOT_A_PERSON`: a yank is always the decision of a person, so a
compromised workflow can publish at most a new version and never hide the good ones. The checks
run in this order and the first failure is the answer:

| Code | Status | When |
| --- | --- | --- |
| `UNAUTHENTICATED`, `SESSION_EXPIRED`, `OIDC_TOKEN_INVALID` | 401 | as for a publication |
| `NOT_A_PERSON` | 403 | the token is a workflow's |
| `BAD_REQUEST` | 400 | the name, the version, `yanked` or `reason` is not in its form, or the reason is longer than 500 characters |
| `VERSION_NOT_FOUND` | 404 | the package or the version is not in the index on `main` |
| `NOT_OWNER` | 403 | the account of the token is not the owner account of the package, the id in `accounts/<owner>`. An organisation's `publishers` do not yank: only the owner account does |
| `ALREADY_YANKED` | 409 | yank requested, the line has `yanked: true` already |
| `NOT_YANKED` | 409 | undo requested, the line is not yanked |
| `RATE_LIMITED` | 429 | the limit of publications is reached; yanks count with publications |
| `PULL_REQUEST_OPEN` | 409 | a pull request of a yank for the same version is open |
| `AUTO_MERGE_FAILED` | 502 | the pull request was opened but auto-merge could not be turned on |

Otherwise the service opens a pull request as the App on the branch `yank/<owner>-<name>-<version>`
with the title `fix: yank <owner>/<name> <version>` (`unyank` for an undo). It changes exactly one
line of `index/<owner>/<name>`: the value of `yanked`, every other byte of the file kept (the
compiler writes the keys of a line in alphabetical order, compact, so the usual change is the last
token). The body says what is yanked, quotes the reason when there is one, and ends with
`Publisher: github:<account id>`. It asks for auto-merge and answers 202 `{"id", "url"}`. The check
`verify` treats it as the kind `yank` (see the README); after the merge the jobs of `publish` write
the changed index file and `search.json` to the stores and upload no archive (ADR-0145 [Y4]).

`GET /v1/publications/<number>` answers for such a pull request with the same states and the same
shape. The pull request of a yank has no archive to wait for, so once it is merged the state is
`published` at once (the index line on `main` has the new value), and `url` is the address of the
pull request. A failed check is `refused` with its findings; a pull request closed without a merge
is `failed`; `publishing` never occurs for a yank.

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
