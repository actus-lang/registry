import type { Rebuilder, RebuildRequest, RebuildResult } from "./rebuilder.js";

/** A `Rebuilder` for tests: returns a fixed result, or throws a fixed error, and records its calls. */
export class FakeRebuilder implements Rebuilder {
  readonly calls: RebuildRequest[] = [];

  constructor(private readonly outcome: RebuildResult | Error) {}

  rebuild(request: RebuildRequest): Promise<RebuildResult> {
    this.calls.push(request);
    return this.outcome instanceof Error ? Promise.reject(this.outcome) : Promise.resolve(this.outcome);
  }
}
