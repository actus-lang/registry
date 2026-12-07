import { runAction } from "../runtime/index.js";
import { publishFromEnvironment } from "./environment.js";

process.exitCode = await runAction(process.env, publishFromEnvironment);
