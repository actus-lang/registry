import { describe, expect, it, vi } from "vitest";
import worker from "../../src/service/worker.js";
import { ENV } from "./service-world.js";

describe("the Worker", () => {
  it("exports a fetch handler that answers JSON and logs one line", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const response = await worker.fetch(new Request("https://registry.actus-lang.org/nothing"), ENV);
    expect(response.status).toBe(404);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({ path: "/nothing", status: 404, outcome: "NOT_FOUND" });
    log.mockRestore();
  });
});
