import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { isOwnerName, isPackageName } from "../../index/index.js";
import type { ProcessRunner } from "../../rebuild/index.js";
import { type ActionResult, markdownText } from "../runtime/index.js";
import { checkCompilerVersion } from "./compiler-check.js";
import { type PublicationOutcome, isFinalState, readPublication, sendPublication } from "./service-client.js";
import { readPublicationFiles } from "./read-publication-files.js";

export interface PublishActionOptions {
  /** `<owner>/<name>`. */
  readonly package: string;
  /** The base address of the service: https, no trailing slash. */
  readonly service: string;
  readonly actusBinary: string;
  /** Where `actus publish` runs: the package's working directory. */
  readonly workingDirectory: string;
  /** A directory in which a temporary output directory is made. */
  readonly temporaryRoot: string;
  /** The address of the registry's `config.json`, whose `compiler` field the workflow's Actus must match. */
  readonly registryConfigUrl: string;
  /** The environment of the `actus` child: no `GIT_*`, no token of the runner. */
  readonly childEnvironment: Readonly<Record<string, string>>;
  /** True: wait for the outcome. False: return once the service accepted the publication. */
  readonly wait: boolean;
  readonly runner: ProcessRunner;
  readonly fetch: typeof fetch;
  /** Asks GitHub for the OpenID Connect token of the run. */
  readonly requestToken: () => Promise<string>;
  readonly sleep: (milliseconds: number) => Promise<void>;
  readonly now: () => number;
  readonly pollIntervalMilliseconds: number;
  /** The longest the action waits for a final state. */
  readonly timeoutMilliseconds: number;
}

const MAX_CONSECUTIVE_STATUS_FAILURES = 5;

function splitPackage(text: string): { owner: string; name: string } {
  const [owner = "", name = "", ...rest] = text.split("/");
  if (rest.length > 0 || !isOwnerName(owner) || !isPackageName(name)) throw new Error(`"${text}" is not a package in the form <owner>/<name>`);
  return { owner, name };
}

/** Polls the status until a final state, a bounded time, or repeated failures of the status request. */
async function awaitOutcome(options: PublishActionOptions, id: number): Promise<PublicationOutcome | undefined> {
  const deadline = options.now() + options.timeoutMilliseconds;
  const connection = { service: options.service, fetch: options.fetch };
  let failures = 0;
  while (options.now() < deadline) {
    try {
      const outcome = await readPublication(connection, id);
      failures = 0;
      if (isFinalState(outcome.state)) return outcome;
    } catch (error) {
      failures += 1;
      if (failures >= MAX_CONSECUTIVE_STATUS_FAILURES) throw error;
    }
    await options.sleep(options.pollIntervalMilliseconds);
  }
  return undefined;
}

function link(url: string): string {
  return url === "" ? "" : ` ${markdownText(url)}`;
}

function describe(subject: string, id: number, outcome: PublicationOutcome | undefined, accepted: { url: string }, wait: boolean): ActionResult {
  const outputs = { id: String(id), state: outcome?.state ?? "accepted", url: outcome?.url ?? accepted.url };
  if (outcome?.state === "published") {
    return { passed: true, summary: `## Published ${markdownText(subject)}\n\nThe archive is at${link(outcome.url)}\n`, lines: [`published ${subject}: ${outcome.url}`], outputs };
  }
  if (outcome === undefined && !wait) {
    const text = `accepted ${subject}; the pull request is${link(accepted.url)}`;
    return { passed: true, summary: `## Accepted ${markdownText(subject)}\n\nThe registry accepted the publication and did not wait for the outcome. Pull request:${link(accepted.url)}\n`, lines: [text], outputs };
  }
  if (outcome === undefined) {
    const text = `${subject} is still not published when the time is up; the pull request is${link(accepted.url)}`;
    return { passed: false, summary: `## ${markdownText(subject)} is still being published\n\nThe time to wait is up. Pull request:${link(accepted.url)}\n`, lines: [text], outputs };
  }
  const rows = outcome.findings.map((item) => `| \`${markdownText(item.code)}\` | ${markdownText(item.message)} |`);
  const table = rows.length === 0 ? "" : ["", "| Code | Finding |", "| --- | --- |", ...rows, ""].join("\n");
  const verdict = outcome.state === "refused" ? "refused" : "failed";
  const lines = [`${subject} ${verdict}:${link(outcome.url)}`, ...outcome.findings.map((item) => `${item.code}: ${item.message}`)];
  return { passed: false, summary: `## ${markdownText(subject)} ${verdict}\n\nPull request:${link(outcome.url)}\n${table}`, lines, outputs };
}

/**
 * ADR-0143 [P7]: builds the publication with `actus publish --package --out` (no network write),
 * proves the run with its OpenID Connect token, sends the index line and the provenance to the
 * service, and waits for the outcome ([P4]). The outcome is `passed` only for a published version, or
 * an accepted one when `wait` is false.
 */
export async function runPublishAction(options: PublishActionOptions): Promise<ActionResult> {
  const { owner, name } = splitPackage(options.package);
  const output = await mkdtemp(join(options.temporaryRoot, "publish-"));
  try {
    await checkCompilerVersion({ ...options, configUrl: options.registryConfigUrl, actusBinary: options.actusBinary });
    await options.runner.run({
      file: options.actusBinary,
      args: ["publish", "--package", options.package, "--out", output],
      cwd: options.workingDirectory,
      env: options.childEnvironment,
      label: "actus publish",
    });
    const files = await readPublicationFiles(output, owner, name);
    const token = await options.requestToken();
    const accepted = await sendPublication({ service: options.service, fetch: options.fetch }, token, { indexLine: files.indexLine, provenance: files.provenance });
    const subject = `${options.package} ${files.version}`;
    const outcome = options.wait ? await awaitOutcome(options, accepted.id) : undefined;
    return describe(subject, accepted.id, outcome, accepted, options.wait);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
}
