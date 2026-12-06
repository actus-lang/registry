import { execFile } from "node:child_process";

const EXCERPT_LENGTH = 500;
const TIMEOUT_MILLISECONDS = 10 * 60 * 1000;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

export interface ProcessCommand {
  /** The program, run without a shell. */
  readonly file: string;
  readonly args: readonly string[];
  readonly cwd: string;
  /** The whole environment of the child; nothing is inherited. */
  readonly env: Readonly<Record<string, string>>;
  /** What an error calls the command, for example `git clone`. */
  readonly label: string;
}

/** Runs a child process. It rejects with the label and the end of stderr when the child fails. */
export interface ProcessRunner {
  /** The standard output of the child. */
  run(command: ProcessCommand): Promise<string>;
}

/** The excerpt of a stderr text an error carries: its end, trimmed, where the reason usually is. */
export function stderrExcerpt(stderr: string): string {
  const trimmed = stderr.trim();
  return trimmed.length <= EXCERPT_LENGTH ? trimmed : `...${trimmed.slice(-EXCERPT_LENGTH)}`;
}

/** The real runner: `execFile`, so no shell is involved. */
export class ExecProcessRunner implements ProcessRunner {
  run(command: ProcessCommand): Promise<string> {
    return new Promise((resolve, reject) => {
      const options = { cwd: command.cwd, env: { ...command.env }, timeout: TIMEOUT_MILLISECONDS, maxBuffer: MAX_OUTPUT_BYTES };
      execFile(command.file, [...command.args], options, (error, stdout, stderr) => {
        if (error === null) {
          resolve(stdout);
          return;
        }
        const reason = stderr.trim() === "" ? error.message : stderrExcerpt(stderr);
        reject(new Error(`${command.label} failed: ${reason}`));
      });
    });
  }
}
