import { parseIndexLine, setYanked } from "../../index/index.js";
import type { NewPullRequest } from "../github-app/client.js";
import type { YankRequest } from "./request.js";

/** The branch of the pull request of a yank or of taking it back; one branch for both, so one pull request per version is open ([Y2]). */
export function yankBranch(owner: string, name: string, version: string): string {
  return `yank/${owner}-${name}-${version}`;
}

/**
 * [Y2]: the text of the index file with the `yanked` value of the line of `version` changed and
 * every other byte kept. Throws when the file has no line of that version.
 */
export function yankedIndexText(indexText: string, version: string, yanked: boolean): string {
  let found = false;
  const lines = indexText.split("\n").map((raw) => {
    const line = parseIndexLine(raw);
    if (!line.ok || line.value.version !== version) return raw;
    found = true;
    return setYanked(raw, yanked);
  });
  if (!found) throw new Error(`the index has no line for ${version}`);
  return lines.join("\n");
}

function quoted(reason: string): string {
  return reason.split("\n").map((line) => `> ${line}`).join("\n");
}

/** [Y2]: the pull request; its body says what is yanked and why, and ends with `Publisher: <publisher>`. */
export function yankPullRequest(request: YankRequest, indexPath: string, content: string, publisher: string): NewPullRequest {
  const { owner, packageName, version, yanked, reason } = request;
  const verb = yanked ? "Yank" : "Unyank";
  const sentence = yanked
    ? `Yank of ${owner}/${packageName} ${version}, sent to the registry service. A new resolution will not choose this version; a lockfile that names it still builds.`
    : `Taking back the yank of ${owner}/${packageName} ${version}, sent to the registry service. A new resolution may choose this version again.`;
  const why = reason === undefined ? "" : `\n\nReason:\n\n${quoted(reason)}`;
  return {
    branch: yankBranch(owner, packageName, version),
    title: `fix: ${verb.toLowerCase()} ${owner}/${packageName} ${version}`,
    body: `${sentence}${why}\n\nPublisher: ${publisher}`,
    files: [{ path: indexPath, content }],
  };
}
