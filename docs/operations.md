# Operating the registry

This is the runbook of the registry (ADR-0142). It covers the set-up of step 4, the repair of the
storage, and how to add a second store. The files to copy into the index repository are in
[`registry-index/`](registry-index/).

## The parts

- `actus-lang/registry` (this repository) holds the code. The index repository uses it by
  commit id, for example `actus-lang/registry/actions/verify@<commit>`. A change of that commit id
  is a reviewed pull request to the index repository.
- `actus-lang/registry-index` holds the data and the three workflows: `verify.yml`, `publish.yml`
  and `copy.yml`.
- Cloudflare R2 holds the archives and a copy of the index files. It is served at
  `packages.actus-lang.org`.

A publication is a pull request to the index repository. `verify` checks it, without secrets.

A maintenance pull request changes only files outside `index/`, `owners/`, `accounts/`,
`sources/` and `provenance/`: workflows, the pin of this repository, `stores.json`, `config.json`,
the README or `CODEOWNERS`. `verify` passes it with the sentence "No publication: a maintenance
change." and it is merged only after a maintainer's review. A pull request that mixes a
publication with such a file is refused.

A yank is a pull request that changes only the `yanked` value of one line of one file
`index/<owner>/<name>` (ADR-0145). `verify` sorts it as the kind `yank` (the output `kind` is `yank`
and the summary says "Yank check passed"), checks that its publisher is the owner account of the
package and builds nothing. The service of the registry opens it for `actus yank`; a person can
also open it by hand. A pull request that changes `yanked` together with anything else is refused
with `YANK_NOT_ALONE`. The kinds of `verify` are `publication`, `yank` and `maintenance`.

After the merge, `publish` runs two jobs. `rebuild` has no secrets. It builds the new version again
and keeps the archive as a workflow artifact. `upload` holds the store keys. It runs no package
code and no `actus`. It checks the `sha256` of each archive against the merged index line and then
writes to the stores. After the upload step, the step `catalog` of the same job writes
`search.json` (ADR-0144 [S2], [S3]) to every store, beside `config.json`: the catalog of the
registry, `{"version":1,"packages":[...]}`, built from `index/` and `provenance/` of the merged
index and nothing else. It reads no archive and runs no package code. A package appears with its
newest version that is not yanked and not a pre-release (else the newest that is not yanked), its
`description`, `runtime` and `effects`, every version that is not yanked oldest first, and the
`repository` of the newest provenance record; a package with no version that is not yanked is
absent. It is written on every push to `main`, so it follows a publication and a yank alike, and it
is served at `https://packages.actus-lang.org/search.json`. The catalog is a convenience; the index
stays the source of truth.

A push that only yanks a version (or takes a yank back) changes one index line and publishes no
version (ADR-0145 [Y4]): `rebuild` builds nothing, `upload` writes no archive, only the changed
`index/<owner>/<name>` file and `config.json`, and `catalog` writes `search.json` again, so the
version leaves or returns to `versions`.

## The registry compiler

The workflows install the pinned `actus` from a release of `actus-lang/actus`. The first release
that has `actus publish --package` with provenance (ADR-0142 step 2) is 0.5.0, and the templates
pin it:

- `ACTUS_VERSION: "0.5.0"` in `verify.yml` and `publish.yml`, and `"compiler": "0.5.0"` in
  `config.json`. They must be equal. A test of this repository checks the templates.
- `ACTUS_SHA256` in both workflows: the `sha256` of
  `actus-0.5.0-x86_64-unknown-linux-gnu.tar.xz`, copied from the `SHA256SUMS` file of the release.

To move to a later release, change the three versions together and copy the new `sha256` from the
`SHA256SUMS` file of that release. Do not type it from memory.
Moving the pin is a pull request. It never changes a line that is published.

The same holds for `<REGISTRY_SHA>` in the `uses:` lines: put the full commit id of a tagged release
of this repository there.

## Set-up (step 4)

Do these in order. Nothing is public until the last one.

### 1. The index repository

1. Create `actus-lang/registry-index`, public, with `main` as the default branch.
2. Create the team `registry-maintainers` in the organization.
3. Commit these files to `main`, with `<REGISTRY_SHA>` replaced by the commit id of a tagged
   release of this repository:
   `.github/workflows/verify.yml`, `.github/workflows/publish.yml`,
   `.github/workflows/copy.yml`, `.github/CODEOWNERS`, `config.json` and `stores.json`.
   The first push creates the branch, so `publish` fails for it (`github.event.before` is all
   zeros). This is expected, because that push publishes no version.
4. Settings, Actions, General: allow only the actions that the workflows use. Set the default
   workflow permissions to read. Do not allow Actions to create or approve pull requests.
5. Settings, Rules (branch protection) for `main`:
   - Require a pull request before merging, with at least one approval.
   - Require review from code owners (the `CODEOWNERS` file names the team).
   - Dismiss stale approvals when new commits are pushed.
   - Require the status check `verify` to pass, and require the branch to be up to date.
   - Require the merge queue, with `verify` as the required check. `verify` runs on `merge_group`
     too. The queue event has no pull request, so the action reads the number from the queue
     branch (`gh-readonly-queue/<base>/pr-<n>-<sha>`; any other form is refused) and asks the API
     for the author of that pull request. The queue's commit is checked as the head.
   - Block force pushes and deletion. Do not allow anyone to bypass, owners included.
   - No direct pushes: every change, including a change of a workflow, is a pull request.

### 2. The R2 bucket

1. Create the bucket, for example `actus-packages`. Note the account id.
2. Add the bucket lock rule (ADR-0142 [O13]): prefix `archives/`, locked indefinitely. An archive
   must never be overwritten or deleted. The `dl` template in `config.json` is
   `https://packages.actus-lang.org/archives/{owner}/{name}/{version}.tar`, so every archive key is
   `archives/<owner>/<name>/<version>.tar`, and `index/`, `owners/` and `config.json` stay
   writable. Test the rule: try to overwrite and to delete one archive by hand. Both must fail.
3. Add the custom domain `packages.actus-lang.org` to the bucket. Check that the DNS record and the
   certificate are active.
4. Turn the `r2.dev` public address off.
5. Set the cache rules: `archives/` immutable with a long lifetime, `index/`, `owners/`,
   `config.json` and `search.json` with a short lifetime.
6. Create an API token that is scoped to this one bucket, with object read and write, and nothing
   else. Note the access key id and the secret. They are shown once.
7. Set `endpoint` in `stores.json` to `https://<account-id>.r2.cloudflarestorage.com` and
   `bucket` to the bucket name.

### 3. The protected environment

1. Settings, Environments, create `registry-storage`.
2. Restrict deployment to the branch `main`.
3. Required reviewers is the owner's choice. If it is on, every publication waits for a
   maintainer to approve the `upload` job, after the pull request was approved. If it is off, the
   merge is the only approval. Both are safe, because `upload` runs no package code. Decide, and
   write the decision in the pull request that adds the environment.
4. Add the secrets to this environment, not to the repository: `R2_ACCESS_KEY_ID` and
   `R2_SECRET_ACCESS_KEY`. The workflows map them to `REGISTRY_STORE_R2_ACCESS_KEY_ID` and
   `REGISTRY_STORE_R2_SECRET_ACCESS_KEY`.

### 4. A dry run

1. Replace `<REGISTRY_SHA>`, as above.
2. Open a pull request that publishes a test package from a repository you own. Check that `verify`
   passes and that its summary says so.
3. Open a pull request that breaks one rule, for example a changed README. Check that `verify`
   fails with `PATH_NOT_ALLOWED`.
4. Merge the first one. Check the `rebuild` and `upload` jobs, the object in the bucket, and that
   `https://packages.actus-lang.org/archives/<owner>/<name>/<version>.tar` and
   `https://packages.actus-lang.org/index/<owner>/<name>` answer.
5. Run `actus add` against the registry from a clean directory.
6. Run the repair procedure below once, into a second empty bucket, before the registry opens.

## When a publication fails after the merge

`rebuild` or `upload` can fail after a merge, for example when the build is not the same as in the
pull request. Nothing is uploaded then: the index files in the stores are written last. The index
repository has the line, but the stores do not. Fix it with a pull request that reverts the
merge, or, when the cause was temporary, run the failed workflow again. Running `upload` again is
safe: an archive that exists with the same bytes is accepted, and one with other bytes stops the
run.

## Repair: build the storage again from the index repository

Use this when a store lost files, or when a store is new and empty. The index repository is the
source of truth for the index files. The archives come from another store, or from source.

1. Archives from another store. If another store has them, run the `copy` workflow with that store
   as `source` and the repaired store as `target`. It copies each archive that the index names and
   the target lacks, and checks its `sha256` against the index line. Its summary lists every archive
   that it could not copy.
2. Archives from source. For an archive that no store has, read
   `provenance/<owner>/<name>/<version>.json` and check out the recorded repository at the recorded
   commit. Run the pinned `actus publish --package <owner>/<name> --to <index checkout> --out <dir>`
   there, with the index checkout at the commit before the line was added. The archive must have the
   `sha256` of the index line. Write it to the store at its archive key. If the source repository is
   gone and no store has the archive, it is lost; say so in a pull request or an issue.
3. Index files. Run the `upload` action with an empty directory as `before`, the merged index as
   `after`, and a directory holding every archive at its archive key as `archives`. It plans every
   line of the index, checks every `sha256` and writes every archive that is missing, then every
   `index/` file, every `owners/` file and `config.json`. Then run the `catalog` action with the merged
   index as `after`: it writes `search.json` again from the index alone.
4. Check. For each line of the index the archive must be in the store with the `sha256` of the
   line. Run `actus add` against the repaired store from a clean directory.

## Adding a second store

The preferred second store is Backblaze B2 with Object Lock in compliance mode, in its own
account (ADR-0142 [O14]). The steps are the same for any store with the S3 interface.

1. Create the bucket, with a lock on the archives, and an API key for this bucket only, in an account
   that is independent of the first one.
2. In `stores.json`, add an entry. Names are lower case letters, digits and hyphens.

   ```json
   {"stores":[
     {"bucket":"actus-packages","endpoint":"https://<account-id>.r2.cloudflarestorage.com","kind":"s3","name":"r2"},
     {"bucket":"actus-packages-backup","endpoint":"https://s3.<region>.backblazeb2.com","kind":"s3","name":"b2"}
   ]}
   ```

3. Add the two secrets to the `registry-storage` environment. The variable names come from the store
   name: the name `b2` gives `REGISTRY_STORE_B2_ACCESS_KEY_ID` and
   `REGISTRY_STORE_B2_SECRET_ACCESS_KEY`. A hyphen in the name becomes an underscore.
4. Map them in the `env:` of the upload step and of the catalog step in `publish.yml`, and of the copy step in `copy.yml`.
5. Open one pull request with the three changes. Review it as a change of who holds the keys.
6. After the merge, run the `copy` workflow with `source` `r2` and `target` `b2`. Read the summary.
   It must say `failed 0`. If an archive failed, repair it first.
7. From the next merge on, `upload` writes to both stores. The upload code does not change.

The `upload` job stops at the first failing store. A store that is late can be filled again with
the copy workflow.
