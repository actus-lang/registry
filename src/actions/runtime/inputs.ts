export type ActionEnvironment = Readonly<Record<string, string | undefined>>;

/** The variable GitHub sets for an input: the name upper-cased, spaces as `_`, hyphens kept. */
export function inputVariable(name: string): string {
  return `INPUT_${name.replaceAll(" ", "_").toUpperCase()}`;
}

/** The trimmed value of an input, or `undefined` when the workflow gave none or an empty one. */
export function readInput(env: ActionEnvironment, name: string): string | undefined {
  const value = env[inputVariable(name)]?.trim();
  return value === undefined || value === "" ? undefined : value;
}

/** The value of an input that the action needs; throws naming the input when it is missing. */
export function requireInput(env: ActionEnvironment, name: string): string {
  const value = readInput(env, name);
  if (value === undefined) throw new Error(`the input "${name}" is required`);
  return value;
}
