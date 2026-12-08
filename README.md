# Actus registry

The code of the Actus package registry. It is the code side of
[ADR-0142](https://github.com/actus-lang/actus/blob/main/docs/decisions/ADR-0142-registry-operations.md)
(registry operations), which builds on ADR-0139 (the registry and its index).

The data lives in a second repository, `actus-lang/registry-index`: the index
files, the names files, the account and source records, the provenance records
and the workflow files that call this code. A publication is a pull request to
that repository. This repository holds the checks that decide whether such a
pull request may be merged, and the stores the registry writes to. The two are
split on purpose: a publication pull request must not be able to change the code
that checks it ([O1], [O2]).

## Status

Phase A: the decision code. Phase B1: the I/O behind it (GitHub API client,
git and `actus` rebuilder, S3 store, upload and copy). Phase B2: four GitHub actions
(`actions/<name>/`, with the bundle in `dist/`), the workflow templates for the index
repository and the operations guide.

```text
src/
  bytes/        UTF-8 and byte comparison
  finding/      a finding (stable code and message) and the result of a parse
  index/        index lines and files, names files, config.json (ADR-0139)
  publication/  the rules a pull request must follow, over a base and a head tree
  identity/     account records; may the author publish for the owner ([O6], [O7])
  source/       source records and provenance; repository and tag checks ([O8], [O9])
  github/       the GitHubDirectory interface, HttpGitHubDirectory (REST API) and an in-memory fake
  stores/       the Store interface, DirectoryStore, S3Store (aws4fetch) and stores.json ([O14])
  rebuild/      ProcessRebuilder: git clone at the commit, then the pinned `actus publish --package`
  upload/       planUpload (new index lines, and yanks, between two trees) and runUpload (archives, then index files)
  catalog/      buildCatalog: search.json from index/ and provenance/ alone (ADR-0144 [S3])
  copy/         copyArchives: fill a store from another, checking each sha256
  verify/       the whole verify decision, the Rebuilder interface and a fake
  actions/      the logic and the entry point of each action; runtime/ reads inputs and the event,
                reads a checkout into a FileTree, writes the summary and the outputs
actions/        action.yml of verify, rebuild, upload, catalog and copy, and their committed dist/index.mjs
docs/           operations.md and registry-index/ (templates for actus-lang/registry-index)
test/           mirrors src/
```

## How a pull request is checked

`verifyPublication` takes the base tree, the head tree, the numeric id of the
author, a `GitHubDirectory` and a `Rebuilder`. It returns a report: passed or
failed, and a list of findings in a fixed order. Each finding has a stable code
and a plain message.

1. Trees (`inspectPublication`, no network). Only paths under `index/`,
   `owners/`, `accounts/`, `sources/` and `provenance/` change, and nothing is
   deleted. One pull request publishes exactly one version: one index file
   gains exactly one line, and no other registry file changes except the files
   of that publication. The existing lines of the index file are byte identical
   and in order. The new line names `<owner>/<name>` of its path and a version
   that is not published yet. The names file keeps its names and lists the
   package once. The provenance file of the version is added in its exact form.
   The account and source records are unchanged if they exist, and added in
   their exact form if they do not.
2. Identity: the account record still names the account that holds the owner
   name, and the author is that user, or is listed in `publishers` of the
   organization. For a pull request of the registry App (input `registry-app-login`) the publisher
   is the one in the last line of the body, `Publisher: github:<id>` (checked like an author) or
   `Publisher: github-workflow:<repository id>` (must be the source binding); see the publishing
   service in [docs/service.md](docs/service.md).
3. Source: the repository belongs to the owner's account, its id is the one in
   `sources/<owner>/<name>`, and the tag names the recorded commit.
4. Rebuild: the `Rebuilder` builds the version again from the recorded commit.
   Its index line and provenance must equal the pull request's, byte for byte.
   A difference is reported field by field.

A later step runs only when the steps before it found nothing, so the registry
never checks out the repository of someone who may not publish.

## The actions

The index repository calls five actions of this repository (and package repositories call a fifth, `actions/publish`, to publish from GitHub Actions: [docs/publish-from-github-actions.md](docs/publish-from-github-actions.md)), by commit id. Each is a Node 24
action with no `@actions/*` package: `src/actions/runtime/` reads the `INPUT_*` variables, the
event file, writes the job summary and the outputs. The logic of each action is a function that
tests call with temporary directories and fakes. `main.ts` only connects the environment to it.

| Action | Runs | Secrets | What it does |
| --- | --- | --- | --- |
| `actions/verify` | `pull_request`, `merge_group` | none, `contents: read` | `verifyPublication` over the base and head checkouts. Author id from the event; in the merge queue from the API, for the pull request numbered in the queue branch. Summary table of findings, exit 1 on any finding. |
| `actions/rebuild` | `push` to main, job `rebuild` | none, `contents: read` | `planUpload(before, after)`, then rebuilds each new version from its provenance commit. The rebuilt index line must equal the merged line and the archive must have its `sha256`. Archives go to `<out>/<archive key>`. |
| `actions/upload` | `push` to main, job `upload` | store keys, environment `registry-storage` | `runUpload` over the archives of the rebuild job. It runs no git, no `actus` and no child process; a test checks that its bundle has none. |
| `actions/catalog` | `push` to main, a step of job `upload`, after the upload step | store keys, environment `registry-storage` | `buildCatalog` over the merged index (`index/` and `provenance/` only; no archive is read) and writes `search.json` to every store, beside `config.json` (ADR-0144 [S2], [S3]). It runs after a yank too, which uploads no archive. A test checks that its bundle has no rebuild, no GitHub client and no child process. |
| `actions/copy` | `workflow_dispatch` | store keys, environment `registry-storage` | `copyArchives` from one store of `stores.json` to another. Exit 1 if any archive failed. |

Inputs and outputs are in each `action.yml`. A step that builds someone else's package gets a
reduced environment (`PATH`, `HOME`, locale and a few more): the token and the inputs of the
action never reach `actus publish`, which runs the tests of the package.

`verify` sorts a pull request by the paths it changes (added, changed or deleted):

- **Maintenance**: it changes nothing under `index/`, `owners/`, `accounts/`, `sources/` or
  `provenance/`. There is no publication, so `verify` passes with no finding and says so in the
  summary. The output `kind` is `maintenance`. A maintainer reviews it before the merge; the
  repository rules enforce that, not `verify`. An empty change is maintenance too.
- **Yank**: it changes `yanked` of one line of one file `index/<owner>/<name>` and nothing else
  (ADR-0145 [Y3]): the line is equal before and after in every key except `yanked`, the file keeps
  its number of lines, and no other file changes. `kind` is `yank`. It passes when the publisher
  (the author, or the `Publisher:` line of a pull request of the App) is the owner account of the
  package (the id in `accounts/<owner>`); a workflow publisher is `YANK_NOT_A_PERSON`, another
  account is `AUTHOR_NOT_ALLOWED`. It builds nothing. A pull request that changes `yanked`
  together with another key, another line or another file is refused with `YANK_NOT_ALONE`.
  (A pull request that appends a line and also changes `yanked` of an old line is not a yank:
  it is a publication that changed an existing line, `INDEX_BASE_CHANGED`.)
- **Publication**: it changes those directories and nothing else. The rules above apply, and
  `kind` is `publication`.
- **Mixed**: it changes those directories and also anything else, such as a workflow or the
  README. It is refused, so a publication can never carry a workflow change.

`verify` reads the whole head checkout, not only the registry files, so that a changed workflow
or README next to a publication is a finding (`PATH_NOT_ALLOWED`). The other actions read only `config.json`,
`stores.json`, `index/`, `owners/`, `accounts/`, `sources/` and `provenance/`. Every reader refuses
a symbolic link.

### Bundles

```sh
npm run bundle   # esbuild: actions/<name>/dist/index.mjs, deterministic
```

GitHub runs `dist/index.mjs` without installing anything, so `dist/` is committed. CI of this
repository runs the bundle and fails when `git diff -- actions/` is not empty. Run `npm run bundle`
and commit the result after every change of `src/`.

### For the index repository

`docs/registry-index/` has the templates: `workflows/verify.yml`, `workflows/publish.yml`,
`workflows/copy.yml`, `CODEOWNERS`, `stores.json` and `config.json`. `config.json` has an extra
field `compiler`, the version of the registry compiler (ADR-0142 [O15]); compilers ignore it.
[`docs/operations.md`](docs/operations.md) is the runbook: set-up of step 4, the repair of a store
and adding a second store. The templates pin Actus 0.5.0, the first release with the provenance of
`actus publish --package`, by version and `sha256`; the commit id of this repository is the one
placeholder, `<REGISTRY_SHA>`, filled in when the index repository is set up.

## Record forms

Every JSON record of the registry follows one rule: compact, on one line, keys
in alphabetical order, and a newline at the end. This holds for index lines
(REQ-PKG-0056), provenance, accounts and sources. The byte form is exact: a
record with spaces, another key order or no final newline is refused.

`accounts/<owner>`: `kind` is `user` or `organization`.
`publishers` is a list of account ids, allowed for an organization only; an
organization without it has no publisher.

```json
{"id":1234567,"kind":"user","provider":"github"}
{"id":1234567,"kind":"organization","provider":"github","publishers":[7,8]}
```

`sources/<owner>/<name>`: the numeric id of the repository.

```json
{"provider":"github","repository_id":555}
```

`provenance/<owner>/<name>/<version>.json` is written by `actus publish
--package` (REQ-PKG-0077).

```json
{"commit":"<40 lower case hex digits>","directory":"libs/wire","repository":"https://github.com/work/wire","tag":"libs/wire/v1.2.0"}
```

## Checks

Node 24 or later and npm.

```sh
npm ci
npm run check   # tsc --noEmit, vitest run, eslint
npm run bundle  # the action bundles; commit the result
```

Each of the three also runs alone: `npm run build`, `npm run test`,
`npm run lint`.

## License

MIT OR Apache-2.0, as the Actus compiler. See `LICENSE-MIT` and
`LICENSE-APACHE`.

## Tests that need a compiler

`test/rebuild/real-actus.test.ts` runs the real `git` and `actus publish --package`. It runs only
when `ACTUS_BIN` names an `actus` binary that supports provenance; without it the test is skipped,
which is NOT RUN, not passed:

```sh
ACTUS_BIN=/path/to/actus npm test
```

## Archive keys

An archive key is the path of the expanded `dl` template below the registry base URL, or the
path of the URL itself when it is not below it; empty and `..` segments are dropped
(`archiveKey`, the rule of `actus publish --package`, REQ-PKG-0051). With the registry at
`https://packages.actus-lang.org/archives/{owner}/{name}/{version}.tar` the key is `archives/work/wire/1.0.0.tar`.
