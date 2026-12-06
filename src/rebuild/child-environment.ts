export type Environment = Readonly<Record<string, string | undefined>>;

/**
 * The environment of a child process: the parent's, without any `GIT_*` variable (a hook or a
 * `GIT_DIR` of the surrounding job must not redirect git), and with prompts for credentials off.
 */
export function childEnvironment(parent: Environment, extra: Readonly<Record<string, string>> = {}): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value !== undefined && !name.startsWith("GIT_")) kept[name] = value;
  }
  return { ...kept, GIT_TERMINAL_PROMPT: "0", ...extra };
}
