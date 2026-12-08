import { MemoryGitHubDirectory } from "../src/github/index.js";
import { formatAccountRecord } from "../src/identity/index.js";
import { treeOf } from "../src/publication/index.js";
import { formatProvenance, formatSourceRecord } from "../src/source/index.js";

export const OWNER = "work";
export const PACKAGE = "wire";
export const FULL_NAME = "work/wire";
export const USER_ID = 1234567;
export const REPOSITORY_ID = 555;
export const COMMIT = "a".repeat(40);
export const OTHER_COMMIT = "b".repeat(40);
export const CHECKSUM = `sha256:${"1".repeat(64)}`;
export const REPOSITORY_URL = "https://github.com/work/wire";

export type Files = Record<string, string>;

/** An index line as `actus publish --package` writes it: keys in alphabetical order. */
export function indexLineText(version: string, overrides: Record<string, unknown> = {}): string {
  const fields: Record<string, unknown> = {
    compiler: "0.4.0",
    dependencies: [],
    effects: [],
    interface: `sha256:${"2".repeat(64)}`,
    name: FULL_NAME,
    runtime: "core",
    sha256: CHECKSUM,
    version,
    yanked: false,
    ...overrides,
  };
  const sorted = Object.fromEntries(Object.entries(fields).sort(([left], [right]) => left.localeCompare(right)));
  return JSON.stringify(sorted);
}

export function provenanceText(version: string, directory = ""): string {
  const tag = directory === "" ? `v${version}` : `${directory}/v${version}`;
  return formatProvenance({ commit: COMMIT, directory, repository: REPOSITORY_URL, tag });
}

export const ACCOUNT_TEXT = formatAccountRecord({ provider: "github", id: USER_ID, kind: "user" });
export const SOURCE_TEXT = formatSourceRecord({ provider: "github", repositoryId: REPOSITORY_ID });

/** The account and source records every published package has. */
export function accountAndSource(): Files {
  return { [`accounts/${OWNER}`]: ACCOUNT_TEXT, [`sources/${FULL_NAME}`]: SOURCE_TEXT };
}

/** Files that every repository has and that a publication must leave alone. */
export const REPOSITORY_FILES: Files = {
  "config.json": '{"dl":"https://packages.example.com/{owner}/{name}/{version}.tar"}\n',
  "README.md": "index\n",
  ".github/workflows/verify.yml": "name: verify\n",
};

/** The files a first publication of work/wire 1.0.0 adds to an empty index. */
export const FIRST_PUBLICATION: Files = {
  [`index/${FULL_NAME}`]: `${indexLineText("1.0.0")}\n`,
  [`owners/${OWNER}`]: `${PACKAGE}\n`,
  [`accounts/${OWNER}`]: ACCOUNT_TEXT,
  [`sources/${FULL_NAME}`]: SOURCE_TEXT,
  [`provenance/${FULL_NAME}/1.0.0.json`]: provenanceText("1.0.0"),
};

/** The base and head of a pull request that publishes work/wire 1.0.0 for the first time. */
export function firstPublication(): { base: Files; head: Files } {
  return { base: { ...REPOSITORY_FILES }, head: { ...REPOSITORY_FILES, ...FIRST_PUBLICATION } };
}

/** The base and head of a pull request that publishes work/wire 1.1.0 after 1.0.0. */
export function secondVersion(): { base: Files; head: Files } {
  const base = { ...REPOSITORY_FILES, ...FIRST_PUBLICATION };
  const head: Files = {
    ...base,
    [`index/${FULL_NAME}`]: `${indexLineText("1.0.0")}\n${indexLineText("1.1.0")}\n`,
    [`provenance/${FULL_NAME}/1.1.0.json`]: provenanceText("1.1.0"),
  };
  return { base, head };
}

/** GitHub as the first publication expects it: the account, the repository and the tag. */
export function githubFor(version: string): MemoryGitHubDirectory {
  return new MemoryGitHubDirectory()
    .addAccount(OWNER, { id: USER_ID, kind: "user" })
    .addRepository(OWNER, PACKAGE, { id: REPOSITORY_ID, ownerId: USER_ID })
    .addTag(OWNER, PACKAGE, `v${version}`, COMMIT);
}

export { treeOf };

/** The base and head of a pull request that sets `yanked` of work/wire 1.0.0 (of two published versions) to `yanked`. */
export function yankPullRequest(yanked = true): { base: Files; head: Files } {
  const { head: base } = secondVersion();
  const head: Files = {
    ...base,
    [`index/${FULL_NAME}`]: `${indexLineText("1.0.0", { yanked })}\n${indexLineText("1.1.0")}\n`,
  };
  return { base, head };
}
