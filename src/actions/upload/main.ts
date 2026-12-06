import { runAction } from "../runtime/index.js";
import { uploadFromEnvironment } from "./environment.js";

process.exitCode = await runAction(process.env, uploadFromEnvironment);
