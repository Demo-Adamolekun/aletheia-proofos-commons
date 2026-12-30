// CB-01 — the deterministic ZIP writer the evidence pack uses.
// The pack's reproducibility property (FR-4) rests on these bytes being
// a pure function of entry names and contents.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildZip, crc32, readZip } from "../../src/server/zip.js";

test("zip: round-trips entries and sorts them by name", () => {
  const zip = buildZip([
    { name: "b/two.txt", data: Buffer.from("two") },
    { name: "a.txt", data: Buffer.from("one") },
    { name: "empty", data: Buffer.alloc(0) },
  ]);
  const entries = readZip(zip);
  assert.deepEqual(
    entries.map((e) => e.name),
    ["a.txt", "b/two.txt", "empty"],
  );
  assert.equal(entries[0]!.data.toString(), "one");
  assert.equal(entries[1]!.data.toString(), "two");
  assert.equal(entries[2]!.data.length, 0);
});

test("zip: identical inputs produce identical bytes, regardless of input order", () => {
  const a = buildZip([
    { name: "x", data: Buffer.from("1") },
    { name: "y", data: Buffer.from("2") },
  ]);
  const b = buildZip([
    { name: "y", data: Buffer.from("2") },
    { name: "x", data: Buffer.from("1") },
  ]);
  assert.ok(a.equals(b));
});

test("zip: crc32 matches the standard check value", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
});
