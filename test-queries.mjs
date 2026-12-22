import assert from "node:assert";
import { runQuery } from "./lib/queries.js";
const rows = [{ id: "a", userId: "u" }, { id: "b", userId: "other" }];
let filtered, after = false;
const q = {
  where: (_f, _o, v) => ((filtered = v), q), orderBy: () => q, limit: () => q,
  startAfter: () => ((after = true), q),
  doc: (id) => ({ get: async () => ({ exists: true, data: () => rows.find((r) => r.id === id) }) }),
  get: async () => ({ docs: [{ id: "a", data: () => ({ result: "win" }) }] }),
};
const db = { collection: () => q };
const res = await runQuery(db, "u", "history", { limit: 1, cursor: "b" });
assert.equal(filtered, "u");
assert.equal(after, false);
assert.equal(res.nextCursor, "a");
await runQuery(db, "u", "history", { cursor: "a" });
assert.equal(after, true);
console.log("query tests passed");
