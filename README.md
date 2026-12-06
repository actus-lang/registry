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
git and `actus` rebuilder, S3 store, upload and copy). There are no GitHub action
wrappers, no `dist/` and no workflows yet (phase B2).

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
  upload/       planUpload (new index lines between two trees) and runUpload (archives, then index files)
  copy/         copyArchives: fill a store from another, checking each sha256
  verify/       the whole verify decision, the Rebuilder interface and a fake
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
   organization.
3. Source: the repository belongs to the owner's account, its id is the one in
   `sources/<owner>/<name>`, and the tag names the recorded commit.
4. Rebuild: the `Rebuilder` builds the version again from the recorded commit.
   Its index line and provenance must equal the pull request's, byte for byte.
   A difference is reported field by field.

A later step runs only when the steps before it found nothing, so the registry
never checks out the repository of someone who may not publish.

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
`https://packages.actus-lang.org/{owner}/{name}/{version}.tar` the key is `work/wire/1.0.0.tar`.
