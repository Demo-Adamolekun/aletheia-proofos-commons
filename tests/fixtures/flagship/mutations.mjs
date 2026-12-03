// Package mutations shared by the whole-package differential harness
// (scripts/whole-package-differential.mjs) and the leaf-by-leaf tamper tests
// (tests/integration/whole-package-tamper.test.ts and the Python tamper tests
// in verifier/python/test_aletheia_verify.py).
//
// Ported from the reference implementation's tests/fixtures/flagship/mutations.mjs
// and re-shaped for THIS repository's package format: the manifest is a signed
// envelope (manifest.payload.* / manifest.signature), trust material lives in
// embeddedKeyset (the analogue of the reference tree's flat keys[]), records are
// a mix of plain manifest-listed records and signed envelopes, and the
// revocation list is a signed { format, issuer, issuedAt, entries, signature }
// document. Every function here is generic over that shape: no path below is
// specific to one fixture's values, only to the package format's structure.
//
// Each mutation returns a mutated deep copy; inputs are never modified.

const clone = (o) => JSON.parse(JSON.stringify(o));

/** Every string/number/boolean/null leaf path in the object. */
export function leafPaths(obj, prefix = [], out = []) {
  if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      leafPaths(v, [...prefix, Array.isArray(obj) ? Number(k) : k], out);
    }
  } else {
    out.push(prefix);
  }
  return out;
}

function getAt(doc, path) {
  let o = doc;
  for (const k of path) o = o[k];
  return o;
}

function setAt(doc, path, value) {
  let o = doc;
  for (const k of path.slice(0, -1)) o = o[k];
  o[path.at(-1)] = value;
}

/**
 * Reference-style single-value flip (used by the differential harness, which
 * compares the two verifiers against each other, so a flip that decodes to the
 * same bytes in both implementations is still a valid agreement case):
 *   variant=false — change the last character of a string, +1 a number,
 *                   negate a boolean, null -> 'x'
 *   variant=true  — append 'x' to a string, negate a number,
 *                   negate a boolean, null -> 0
 */
export function flipLeaf(doc, path, variant) {
  const d = clone(doc);
  const v = getAt(d, path);
  if (typeof v === "string") {
    setAt(d, path, variant ? v + "x" : v.length ? v.slice(0, -1) + (v.at(-1) === "0" ? "1" : "0") : "x");
  } else if (typeof v === "number") {
    setAt(d, path, variant ? -v : v + 1);
  } else if (typeof v === "boolean") {
    setAt(d, path, !v);
  } else if (v === null) {
    setAt(d, path, variant ? 0 : "x");
  }
  return d;
}

function altChar(ch) {
  if (ch >= "0" && ch <= "9") return ch === "0" ? "1" : "0";
  if (ch >= "a" && ch <= "z") return ch === "a" ? "b" : "a";
  if (ch >= "A" && ch <= "Z") return ch === "A" ? "B" : "A";
  return "x";
}

/**
 * Tamper-test flip: change the FIRST character of a string (to a different
 * character, never the original), +1 a number, negate a boolean, null -> 'x'.
 * The first character is used — not the last — because a last-character change
 * to a base64url string can leave the decoded bytes unchanged (the final
 * character of an unpadded base64url encoding carries unused low bits), which
 * would masquerade as a verifier accepting a tamper when the mutated document
 * is byte-equivalent where it matters. A first-character change always
 * changes the decoded bytes of a base64url value and always changes a hex,
 * date or identifier string's value.
 */
export function tamperLeaf(doc, path) {
  const d = clone(doc);
  const v = getAt(d, path);
  if (typeof v === "string") {
    setAt(d, path, v.length ? altChar(v[0]) + v.slice(1) : "x");
  } else if (typeof v === "number") {
    setAt(d, path, v + 1);
  } else if (typeof v === "boolean") {
    setAt(d, path, !v);
  } else if (v === null) {
    setAt(d, path, "x");
  }
  return d;
}

function flipAt(pkg, path) {
  return tamperLeaf(pkg, path);
}

/** Named, targeted mutations for this repository's package shape. */
export function namedMutations(pkg) {
  const m = [];
  const push = (name, fn) => {
    try {
      m.push([name, fn(clone(pkg))]);
    } catch {
      // A mutation that does not apply to this package shape is skipped for
      // this package only; the differential harness reports how many applied.
    }
  };

  push("record-field", (p) => flipAt(p, ["records", "events", 1, "type"]));
  push("manifest-generated-at", (p) => flipAt(p, ["manifest", "payload", "generatedAt"]));
  push("manifest-entry-hash", (p) => flipAt(p, ["manifest", "payload", "entries", 0, "sha256"]));
  push("manifest-signature", (p) => flipAt(p, ["manifest", "signature", "value"]));
  push("contents-body", (p) => {
    const key = Object.keys(p.contents)[0];
    return flipAt(p, ["contents", key]);
  });
  push("sth-root-hash", (p) => flipAt(p, ["transparencyLog", "sth", "rootHash"]));
  push("timestamp-gen-time", (p) => flipAt(p, ["timestamp", "tstInfo", "genTime"]));
  push("evaluation-decision-forged", (p) => {
    const ev = p.records.evaluations[0].payload;
    ev.decision = ev.decision === "PERMIT" ? "DENY" : "PERMIT";
    return p;
  });
  push("revocation-entry-added", (p) => {
    p.revocationList.entries = [
      { keyId: "ed25519:00000000000000000000000000000000", revokedAt: "2026-01-01T00:00:00.000Z", reason: "synthetic tamper case" },
    ];
    return p;
  });
  push("revocation-list-removed", (p) => {
    delete p.revocationList;
    return p;
  });
  push("timestamp-removed", (p) => {
    delete p.timestamp;
    return p;
  });
  push("transparency-removed", (p) => {
    delete p.transparencyLog;
    return p;
  });
  push("record-dropped", (p) => {
    p.records.approvals.pop();
    return p;
  });
  return m;
}
