import { tmpdir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { ExecProcessRunner, childEnvironment } from "../../rebuild/index.js";
import { type ActionEnvironment, type ActionResult, readInput, rebuildEnvironment, requireInput } from "../runtime/index.js";
import { requestWorkflowToken } from "./oidc-token.js";
import { runPublishAction } from "./run.js";

const DEFAULT_SERVICE = "https://registry.actus-lang.org";
const REGISTRY_CONFIG_URL = "https://packages.actus-lang.org/config.json";
const POLL_INTERVAL_MILLISECONDS = 5_000;
const WAIT_MILLISECONDS = 20 * 60 * 1000;

function serviceAddress(env: ActionEnvironment): string {
  const service = (readInput(env, "service") ?? DEFAULT_SERVICE).replace(/\/+$/, "");
  if (!service.startsWith("https://")) throw new Error(`the input "service" must be an https address, not ${service}`);
  return service;
}

/** The `directory` input: a path below the workspace; absolute paths and `..` segments are refused. */
export function packageDirectory(env: ActionEnvironment, workspace: string = process.cwd()): string {
  const directory = readInput(env, "directory") ?? "";
  if (isAbsolute(directory) || directory.startsWith("/") || directory.split(/[\\/]/).includes("..")) {
    throw new Error(`the input "directory" must be a path below the workspace, not ${directory}`);
  }
  return resolve(workspace, directory);
}

function waitFlag(env: ActionEnvironment): boolean {
  const text = readInput(env, "wait") ?? "true";
  if (text !== "true" && text !== "false") throw new Error(`the input "wait" must be true or false, not ${text}`);
  return text === "true";
}

/** Wires the inputs and the OpenID Connect variables of a job step to `runPublishAction`. */
export async function publishFromEnvironment(env: ActionEnvironment): Promise<ActionResult> {
  const actus = readInput(env, "actus") ?? "actus";
  const workingDirectory = packageDirectory(env);
  return runPublishAction({
    package: requireInput(env, "package"),
    service: serviceAddress(env),
    actusBinary: actus.includes("/") ? resolve(actus) : actus,
    workingDirectory,
    temporaryRoot: env["RUNNER_TEMP"] ?? tmpdir(),
    registryConfigUrl: REGISTRY_CONFIG_URL,
    childEnvironment: childEnvironment(rebuildEnvironment(env)),
    wait: waitFlag(env),
    runner: new ExecProcessRunner(),
    fetch,
    requestToken: () => requestWorkflowToken(env, fetch),
    sleep: (milliseconds) => new Promise((done) => setTimeout(done, milliseconds)),
    now: () => Date.now(),
    pollIntervalMilliseconds: POLL_INTERVAL_MILLISECONDS,
    timeoutMilliseconds: WAIT_MILLISECONDS,
  });
}
