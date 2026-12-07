# Publishing from GitHub Actions

A package is published from a workflow without a stored secret (ADR-0143 [P7]). The step of the
`publish` action runs `actus publish --package <owner>/<name> --out <dir>`, asks GitHub for an
OpenID Connect token for the audience `registry.actus-lang.org`, and sends the index line and the
provenance record to the registry service. The service accepts the token only when:

- the repository that runs the workflow is the repository the package is bound to (on the first
  publication: the repository named by the provenance record), and it belongs to the owner account;
- the commit the workflow runs at is the commit of the provenance record;
- the signature, the issuer, the audience and the expiry of the token are valid.

The `publishers` list of an organisation does not apply: an organisation publishes from its own
repository without listing anyone. The pull request that the service opens ends with
`Publisher: github-workflow:<repository id>`, and the check `verify` takes the publisher from that
line (ADR-0143 [P12]).

Before it builds anything, the action reads `config.json` of the registry (`https://packages.actus-lang.org/config.json`) and stops at once, naming both versions, when its `compiler` field differs from the version that `<actus> --version` prints, because `verify` compares the index line, which records the compiler, byte for byte.

The job needs `permissions: id-token: write`. Without it the action stops with a message that says
so.

## Example

`.github/workflows/publish.yml` of the package repository. It publishes when a tag `v*` is pushed.
The tag must be the tag of the version: `v<version>` for a package at the repository root. For a
package below the root, set the input `directory` (for example `directory: libs/wire`); the tag must
then be `<directory>/v<version>` (`libs/wire/v1.0.0`), and the `on.push.tags` filter must match it,
for example `tags: ['libs/wire/v*']`.

```yaml
name: publish

on:
  push:
    tags: ['v*']

permissions:
  contents: read

env:
  ACTUS_VERSION: "0.5.0"
  ACTUS_SHA256: "372dab0abfb760c36e0f3d29f9624072776c1ca774b60e08eb0b463da79960b9"

jobs:
  publish:
    runs-on: ubuntu-24.04
    timeout-minutes: 45
    permissions:
      contents: read
      id-token: write
    steps:
      - name: Check out the tag
        uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4
        with:
          persist-credentials: false
      - name: Install the pinned actus
        run: |
          set -eu
          name="actus-${ACTUS_VERSION}-x86_64-unknown-linux-gnu"
          mkdir -p "$RUNNER_TEMP/actus-download" "$RUNNER_TEMP/actus"
          cd "$RUNNER_TEMP/actus-download"
          curl --fail --silent --show-error --location --output "$name.tar.xz" \
            "https://github.com/actus-lang/actus/releases/download/v${ACTUS_VERSION}/$name.tar.xz"
          echo "${ACTUS_SHA256}  $name.tar.xz" | sha256sum -c -
          tar -xJf "$name.tar.xz" -C "$RUNNER_TEMP/actus"
      # Replace <REGISTRY_SHA> with the full commit id of a tagged release of actus-lang/registry.
      - name: Publish
        uses: actus-lang/registry/actions/publish@<REGISTRY_SHA>
        with:
          package: your-name/your_package
          actus: ${{ runner.temp }}/actus/actus-${{ env.ACTUS_VERSION }}-x86_64-unknown-linux-gnu/bin/actus
```

The `ACTUS_SHA256` is the one of the index templates (`docs/registry-index/workflows/`); copy it
from the `SHA256SUMS` file of the release when you move to a later release.

## Inputs and outputs

| Input | Default | Meaning |
| --- | --- | --- |
| `package` | required | `<owner>/<name>` of the package. |
| `service` | `https://registry.actus-lang.org` | The registry service; must be an https address. |
| `actus` | `actus` | Path of the `actus` binary. |
| `directory` | empty | The directory of the package below the workspace; empty is the workspace root. No absolute path and no `..`. |
| `wait` | `true` | `true` waits (up to 20 minutes) until the version is published or refused; `false` returns once the service accepted the publication. |

Outputs: `id` (the number of the publication), `state` (`published`, `refused`, `failed`, or
`accepted`) and `url` (the archive when published, otherwise the pull request).

The step fails unless the version is published, or, with `wait: false`, accepted. Each finding of a
refused publication is in the job summary. `actus publish` runs in a reduced environment: the
tokens of the job and the inputs of the action do not reach the tests of the package. The action
masks the OpenID Connect token in the log and never prints it.
