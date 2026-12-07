/** A pull request author as the event or the API reports it. */
export interface PullRequestAuthor {
  readonly login: string;
  /** The GitHub account type: `Bot` for an App, `User` for a person. */
  readonly type: string;
  /** The text of the pull request body; empty when it has none. */
  readonly body: string;
}

/** Who the registry service says published ([P10]). */
export type PublisherLine =
  | { readonly kind: "github"; readonly accountId: number }
  | { readonly kind: "github-workflow"; readonly repositoryId: number };

const PUBLISHER_LINE = /^Publisher: (github|github-workflow):([1-9][0-9]{0,15})$/;

/**
 * ADR-0143 [P12]: the publisher the LAST non-empty line of the body names, in exactly the form
 * `Publisher: github:<digits>` or `Publisher: github-workflow:<digits>`. `undefined` for a missing
 * line or any other form.
 */
export function parsePublisherLine(body: string): PublisherLine | undefined {
  const lines = body.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  const last = lines.findLast((line) => line.trim() !== "");
  const match = last === undefined ? null : PUBLISHER_LINE.exec(last);
  const id = Number(match?.[2]);
  if (match === null || !Number.isSafeInteger(id)) return undefined;
  return match[1] === "github" ? { kind: "github", accountId: id } : { kind: "github-workflow", repositoryId: id };
}

/**
 * ADR-0143 [P12]: the pull request is the registry App's when its author is the configured App
 * login and an account of type `Bot`. An empty or missing login configures no App.
 */
export function isRegistryAppAuthor(author: PullRequestAuthor | undefined, appLogin: string | undefined): boolean {
  return author !== undefined && appLogin !== undefined && appLogin !== "" && author.login === appLogin && author.type === "Bot";
}
