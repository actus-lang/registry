/**
 * Text that came from a pull request, made safe for the job summary: it stays on one line, and
 * the characters that Markdown or HTML would act on (`|`, `<`, `>`, `` ` ``, `\`, `[`, `]`) are escaped.
 */
export function markdownText(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/[\\|<>`[\]]/g, (character) => `\\${character}`)
    .trim();
}

/** Text for a workflow command line (`::error::`): `%`, CR and LF are encoded as GitHub requires. */
export function commandData(text: string): string {
  return text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}
