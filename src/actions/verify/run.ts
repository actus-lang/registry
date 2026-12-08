import type { Finding } from "../../finding/index.js";
import type { GitHubDirectory } from "../../github/index.js";
import type { PullRequestAuthor } from "../../identity/index.js";
import { verifyPublication, type Rebuilder, type VerifyReport } from "../../verify/index.js";
import { type ActionResult, markdownText, readCheckout } from "../runtime/index.js";

export interface VerifyActionOptions {
  /** The directory of the index repository at the base of the pull request. */
  readonly baseDirectory: string;
  /** The directory of the index repository with the pull request applied; read as data only. */
  readonly headDirectory: string;
  readonly authorId: number;
  /** Login, type and body of the pull request, for the App rule (ADR-0143 [P12]). */
  readonly author?: PullRequestAuthor;
  /** The login of the registry App; empty or missing: no App is configured. */
  readonly registryAppLogin?: string;
  readonly github: GitHubDirectory;
  readonly rebuilder: Rebuilder;
}

const MAINTENANCE_SENTENCE = "No publication: a maintenance change. A maintainer reviews it before the merge.";

function findingRow(item: Finding): string {
  const where = item.path === undefined ? "" : item.path;
  return `| \`${item.code}\` | ${markdownText(where)} | ${markdownText(item.message)} |`;
}

/** The job summary of a yank: the same verdict and table, under the words of a yank (ADR-0145 [Y3]). */
function summarizeYank(report: VerifyReport, publication: string): string {
  if (report.passed) return `## Yank check passed${publication}\n\nNo finding.\n`;
  const rows = report.findings.map(findingRow);
  return [`## Yank check failed${publication}`, "", "| Code | File | Finding |", "| --- | --- | --- |", ...rows, ""].join("\n");
}

/** The job summary of a report: a verdict line, and a table of findings when there are any. */
function summarize(report: VerifyReport): string {
  if (report.kind === "maintenance") return `## ${MAINTENANCE_SENTENCE}\n`;
  const publication = report.publication === undefined ? "" : ` for ${markdownText(`${report.publication.package} ${report.publication.version}`)}`;
  if (report.kind === "yank") return summarizeYank(report, publication);
  if (report.passed) return `## Publication check passed${publication}\n\nNo finding.\n`;
  const rows = report.findings.map(findingRow);
  return [`## Publication check failed${publication}`, "", "| Code | File | Finding |", "| --- | --- | --- |", ...rows, ""].join("\n");
}

/**
 * The verify action (ADR-0142 [O10], [O11]): reads the base and the head checkouts, runs
 * `verifyPublication` and reports the findings. The head is read as data only; nothing in it is
 * run. The head is read whole (not only the registry files), so a changed workflow is a finding.
 */
export async function runVerifyAction(options: VerifyActionOptions): Promise<ActionResult> {
  const base = await readCheckout(options.baseDirectory, "everything");
  const head = await readCheckout(options.headDirectory, "everything");
  const report = await verifyPublication({ base, head, authorId: options.authorId, ...(options.author === undefined ? {} : { author: options.author }), ...(options.registryAppLogin === undefined ? {} : { registryAppLogin: options.registryAppLogin }), github: options.github, rebuilder: options.rebuilder });
  const lines = report.kind === "maintenance" ? [MAINTENANCE_SENTENCE] : report.findings.map((item) => `${item.code}: ${item.message}`);
  return { passed: report.passed, summary: summarize(report), lines, outputs: { passed: String(report.passed), kind: report.kind } };
}
