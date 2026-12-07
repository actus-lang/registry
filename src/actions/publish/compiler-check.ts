import type { ProcessRunner } from "../../rebuild/index.js";

const VERSION = /\d+\.\d+\.\d+[0-9A-Za-z.+-]*/;

/** What the check needs: where the registry's `config.json` is and how to run the compiler. */
export interface CompilerCheckOptions {
  /** The address of the registry's `config.json`. */
  readonly configUrl: string;
  readonly actusBinary: string;
  readonly workingDirectory: string;
  readonly childEnvironment: Readonly<Record<string, string>>;
  readonly runner: ProcessRunner;
  readonly fetch: typeof fetch;
}

/** The `compiler` field of the registry's `config.json`, or undefined when there is none or the file cannot be read. */
async function registryCompiler(configUrl: string, fetcher: typeof fetch): Promise<string | undefined> {
  try {
    const response = await fetcher(configUrl);
    if (!response.ok) return undefined;
    const config: unknown = await response.json();
    if (typeof config !== "object" || config === null) return undefined;
    const compiler = (config as Record<string, unknown>)["compiler"];
    return typeof compiler === "string" && compiler !== "" ? compiler : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The index line records the compiler and `verify` compares the line byte for byte, so a workflow
 * that runs another Actus than the one the registry builds with is refused only after the pull
 * request is open. This stops it before: when `config.json` names a `compiler` and `<actus>
 * --version` names another version on its first line, it throws. No `compiler` field, or an
 * unreadable `config.json`, means no check; the service and `verify` remain the authority.
 */
export async function checkCompilerVersion(options: CompilerCheckOptions): Promise<void> {
  const compiler = await registryCompiler(options.configUrl, options.fetch);
  if (compiler === undefined) return;
  const output = await options.runner.run({
    file: options.actusBinary,
    args: ["--version"],
    cwd: options.workingDirectory,
    env: options.childEnvironment,
    label: "actus --version",
  });
  const firstLine = output.split("\n", 1)[0] ?? "";
  const version = VERSION.exec(firstLine)?.[0] ?? firstLine.trim();
  if (version !== compiler) {
    throw new Error(`the registry builds with Actus ${compiler}; this workflow runs Actus ${version}; install Actus ${compiler} (config.json of ${options.configUrl} names it)`);
  }
}
