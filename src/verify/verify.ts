import { type Finding, finding } from "../finding/index.js";
import type { GitHubDirectory } from "../github/index.js";
import {
  type AccountRecord,
  type PullRequestAuthor,
  checkIdentity,
  checkOwnerAccount,
  mayActForOwner,
  checkWorkflowPublisher,
  isRegistryAppAuthor,
  parsePublisherLine,
} from "../identity/index.js";
import { type FileTree, type Publication, type PullRequestKind, type YankChange, inspectPublication } from "../publication/index.js";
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
  /** The login, type and body of the pull request, for the App rule ([P12]). */
  readonly author?: PullRequestAuthor;
  /** The login of the registry App (`actus-registry[bot]`); empty or missing: no App is configured. */
  readonly registryAppLogin?: string;
  readonly github: GitHubDirectory;
  readonly rebuilder: Rebuilder;
}

export interface VerifyReport {
  /**
   * `maintenance` when the pull request changes no record path: there is no publication to check.
   * `yank` when it changes only the `yanked` value of one index line (ADR-0145 [Y3]).
   */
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
 * ADR-0143 [P12]: the identity findings. The author of the pull request decides ([O7]), except for
 * a pull request of the registry App, where the `Publisher:` line of the body does.
 */
async function publisherFindings(input: VerifyInput, publication: Publication): Promise<Finding[]> {
  const { owner, account, binding } = publication;
  if (!isRegistryAppAuthor(input.author, input.registryAppLogin)) {
    return checkIdentity({ owner, record: account, authorId: input.authorId, github: input.github });
  }
  const line = parsePublisherLine(input.author?.body ?? "");
  if (line === undefined) {
    const message = "the pull request is the registry App's, but its body does not end with Publisher: github:<id> or Publisher: github-workflow:<id>";
    return [finding("PUBLISHER_LINE_INVALID", message)];
  }
  if (line.kind === "github") return checkIdentity({ owner, record: account, authorId: line.accountId, github: input.github });
  return checkWorkflowPublisher({ owner, record: account, binding, repositoryId: line.repositoryId, github: input.github });
}

/**
 * ADR-0145 [Y3]: the identity findings of a yank. The publisher (the author, or the `Publisher:`
 * line of a pull request of the App) must be the owner account of the package; a workflow never
 * yanks.
 */
async function yankFindings(input: VerifyInput, owner: string, account: AccountRecord): Promise<Finding[]> {
  let publisherId = input.authorId;
  if (isRegistryAppAuthor(input.author, input.registryAppLogin)) {
    const line = parsePublisherLine(input.author?.body ?? "");
    if (line === undefined) {
      const message = "the pull request is the registry App's, but its body does not end with Publisher: github:<id>";
      return [finding("PUBLISHER_LINE_INVALID", message)];
    }
    if (line.kind === "github-workflow") {
      return [finding("YANK_NOT_A_PERSON", "a yank is the decision of a person; a workflow cannot yank", { path: `accounts/${owner}` })];
    }
    publisherId = line.accountId;
  }
  const findings = await checkOwnerAccount({ owner, record: account, authorId: publisherId, github: input.github });
  if (!mayActForOwner(account, publisherId)) {
    const message = `account ${publisherId} may not yank for ${owner}: it is not the owner account, nor a publisher the organization lists`;
    findings.push(finding("AUTHOR_NOT_ALLOWED", message, { path: `accounts/${owner}` }));
  }
  return findings;
}

async function verifyYank(input: VerifyInput, yank: YankChange | undefined, trees: readonly Finding[]): Promise<VerifyReport> {
  if (yank === undefined) return { kind: "yank", passed: false, findings: trees };
  const findings = await yankFindings(input, yank.owner, yank.account);
  const publication = { package: `${yank.owner}/${yank.packageName}`, version: yank.version };
  return { kind: "yank", passed: findings.length === 0, findings, publication };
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
  if (inspection.kind === "yank") return verifyYank(input, inspection.yank, inspection.findings);
  const publication = inspection.publication;
  if (publication === undefined) return report(inspection.findings);
  const { owner, packageName, version, account, binding, provenance } = publication;
  const identity = await publisherFindings(input, publication);
  const source = await checkSource({ owner, packageName, version, account, binding, provenance, github: input.github });
  if (identity.length + source.length > 0) return report([...identity, ...source], publication);
  return report(await rebuildFindings(publication, input.rebuilder), publication);
}
