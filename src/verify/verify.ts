import { type Finding, finding } from "../finding/index.js";
import type { GitHubDirectory } from "../github/index.js";
import { checkIdentity } from "../identity/index.js";
import { type FileTree, type Publication, type PullRequestKind, inspectPublication } from "../publication/index.js";
import { checkSource, formatProvenance } from "../source/index.js";
import { compareRebuilt } from "./compare.js";
import type { Rebuilder } from "./rebuilder.js";

export interface VerifyInput {
  /** The index repository at the commit the pull request branches from. */
  readonly base: FileTree;
  /** The index repository with the pull request applied. */
  readonly head: FileTree;
  /** The numeric GitHub id of the author of the pull request. */
  readonly authorId: number;
  readonly github: GitHubDirectory;
  readonly rebuilder: Rebuilder;
}

export interface VerifyReport {
  /** `maintenance` when the pull request changes no record path: there is no publication to check. */
  readonly kind: PullRequestKind;
  readonly passed: boolean;
  /** In a fixed order: trees, identity, source, rebuild. A later stage runs only when the earlier ones have no finding. */
  readonly findings: readonly Finding[];
  /** The package and version, when the pull request names exactly one. */
  readonly publication?: { readonly package: string; readonly version: string };
}

function report(findings: readonly Finding[], publication?: Publication, kind: PullRequestKind = "publication"): VerifyReport {
  const named = publication && { package: publication.indexLine.name, version: publication.version };
  return { kind, passed: findings.length === 0, findings, ...(named ? { publication: named } : {}) };
}

async function rebuildFindings(publication: Publication, rebuilder: Rebuilder): Promise<Finding[]> {
  const { owner, packageName, version, provenance, indexLine } = publication;
  const fullName = `${owner}/${packageName}`;
  try {
    const rebuilt = await rebuilder.rebuild({
      repository: provenance.repository,
      commit: provenance.commit,
      directory: provenance.directory,
      package: fullName,
      version,
    });
    return [
      ...compareRebuilt({ fieldPrefix: "", path: `index/${fullName}`, expected: rebuilt.indexLine, actual: indexLine.raw }),
      ...compareRebuilt({
        fieldPrefix: "provenance.",
        path: `provenance/${fullName}/${version}.json`,
        expected: rebuilt.provenance.trimEnd(),
        actual: formatProvenance(provenance).trimEnd(),
      }),
    ];
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return [finding("REBUILD_FAILED", `the registry could not build ${fullName} ${version} from commit ${provenance.commit}: ${reason}`)];
  }
}

/**
 * The whole decision for a publication pull request (ADR-0142 [O6] to [O11]): the trees,
 * the identity of the author, the source binding and the rebuild. A stage that needs the
 * network or a build runs only when the stages before it found nothing, so a pull request
 * of someone who may not publish never makes the registry check out their repository.
 */
export async function verifyPublication(input: VerifyInput): Promise<VerifyReport> {
  const inspection = inspectPublication(input.base, input.head);
  if (inspection.kind === "maintenance") return report([], undefined, "maintenance");
  const publication = inspection.publication;
  if (publication === undefined) return report(inspection.findings);
  const { owner, packageName, version, account, binding, provenance } = publication;
  const identity = await checkIdentity({ owner, record: account, authorId: input.authorId, github: input.github });
  const source = await checkSource({ owner, packageName, version, account, binding, provenance, github: input.github });
  if (identity.length + source.length > 0) return report([...identity, ...source], publication);
  return report(await rebuildFindings(publication, input.rebuilder), publication);
}
