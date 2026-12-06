import { runAction } from "../runtime/index.js";
import { copyFromEnvironment } from "./environment.js";

process.exitCode = await runAction(process.env, copyFromEnvironment);
