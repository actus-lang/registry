import { runAction } from "../runtime/index.js";
import { rebuildFromEnvironment } from "./environment.js";

process.exitCode = await runAction(process.env, rebuildFromEnvironment);
