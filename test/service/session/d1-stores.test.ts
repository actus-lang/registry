import { describe, expect, it } from "vitest";
import { D1RateLimitStore } from "../../../src/service/rate-limit/index.js";
import { D1SessionStore } from "../../../src/service/session/index.js";
import { sqliteDatabase } from "../sqlite-database.js";

const HASH = "a".repeat(64);

describe("D1SessionStore over schema.sql", () => {
  it("stores, finds and deletes a session by the hash of its token", async () => {
    const store = new D1SessionStore(sqliteDatabase());
    expect(await store.find(HASH)).toBeUndefined();
    await store.put(HASH, { accountId: 1234567, createdAt: 10, expiresAt: 20 });
    expect(await store.find(HASH)).toEqual({ accountId: 1234567, createdAt: 10, expiresAt: 20 });
    expect(await store.delete(HASH)).toBe(true);
    expect(await store.find(HASH)).toBeUndefined();
    expect(await store.delete(HASH)).toBe(false);
  });
});

describe("D1RateLimitStore over schema.sql", () => {
  it("counts the attempts of one account since a time", async () => {
    const store = new D1RateLimitStore(sqliteDatabase());
    await store.record(1, 1000);
    await store.record(1, 2000);
    await store.record(2, 2000);
    expect(await store.countSince(1, 1500)).toBe(1);
    expect(await store.countSince(1, 0)).toBe(2);
    expect(await store.countSince(1, 1000)).toBe(2);
    expect(await store.countSince(3, 0)).toBe(0);
  });

  it("removes attempts older than a day when it records", async () => {
    const store = new D1RateLimitStore(sqliteDatabase());
    await store.record(1, 1000);
    await store.record(1, 1000 + 25 * 3_600_000);
    expect(await store.countSince(1, 0)).toBe(1);
  });
});
