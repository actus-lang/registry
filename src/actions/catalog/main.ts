import { runAction } from "../runtime/index.js";
import { catalogFromEnvironment } from "./environment.js";

process.exitCode = await runAction(process.env, catalogFromEnvironment);
