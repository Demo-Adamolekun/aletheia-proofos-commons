// Control Libraries and Evidence Coverage Mapping (RFC-098) — the pure
// validation layer and the standard library's own consistency.
//
// The governing rules under test: a control must name at least one known
// evidence object type (a control nothing can evidence is a slogan, not
// a control); keys are slugs; framework references are bounded pointers.
// The standard library itself must validate and must name only evidence
// types the coverage computation knows how to gather — otherwise a
// shipped control would be missing by construction forever.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COVERAGE_NOTICE,
  ControlLibraryError,
  EVIDENCE_OBJECT_TYPES,
  STANDARD_CONTROLS,
  validateControlInput,
  type CreateControlInput,
} from "../../src/server/domain/control-library.js";

const base: CreateControlInput = {
  tenantId: "default",
  controlKey: "board-minutes-filed",
  name: "Board minutes filed",
  description: "The deciding body's minutes are filed as a record.",
  evidenceObjectTypes: ["consent"],
  frameworkRefs: [{ framework: "EU AI Act", reference: "Article 14 — Human oversight" }],
  createdBy: "usr_admin",
  nowIso: "2026-12-06T12:00:00.000Z",
};

function expectCode(input: CreateControlInput, code: string): void {
  assert.throws(
    () => validateControlInput(input),
    (error: unknown) => error instanceof ControlLibraryError && error.code === code,
  );
}

test("positive: a complete control validates; duplicate evidence types are folded", () => {
  const out = validateControlInput({ ...base, evidenceObjectTypes: ["consent", "consent", "approval"] });
  assert.deepEqual(out.evidenceObjectTypes, ["consent", "approval"]);
  assert.equal(out.controlKey, "board-minutes-filed");
});

test("negative: an unknown evidence object type is refused by name", () => {
  expectCode({ ...base, evidenceObjectTypes: ["board_vibes"] }, "CONTROL_EVIDENCE_TYPE_UNKNOWN");
});

test("negative: a control with no evidence object types is refused — it could never be evidenced", () => {
  expectCode({ ...base, evidenceObjectTypes: [] }, "CONTROL_EVIDENCE_TYPES_REQUIRED");
});

test("negative: keys must be slugs; names and descriptions are required and bounded", () => {
  expectCode({ ...base, controlKey: "Board Minutes!" }, "CONTROL_KEY_INVALID");
  expectCode({ ...base, name: "  " }, "CONTROL_NAME_REQUIRED");
  expectCode({ ...base, description: "" }, "CONTROL_DESCRIPTION_REQUIRED");
});

test("negative: a framework reference without both halves is refused", () => {
  expectCode({ ...base, frameworkRefs: [{ framework: "", reference: "Article 14" }] }, "CONTROL_FRAMEWORK_INVALID");
  expectCode({ ...base, frameworkRefs: [{ framework: "EU AI Act", reference: "" }] }, "CONTROL_FRAMEWORK_INVALID");
});

test("the standard library validates and names only gatherable evidence types", () => {
  assert.ok(STANDARD_CONTROLS.length >= 10, "the standard library is a real starting library, not a token entry");
  const keys = new Set<string>();
  for (const control of STANDARD_CONTROLS) {
    assert.ok(!keys.has(control.controlKey), `duplicate standard key ${control.controlKey}`);
    keys.add(control.controlKey);
    const out = validateControlInput({
      tenantId: "default",
      controlKey: control.controlKey,
      name: control.name,
      description: control.description,
      evidenceObjectTypes: [...control.evidenceObjectTypes],
      frameworkRefs: control.frameworkRefs.map((r) => ({ ...r })),
      createdBy: "system",
      nowIso: "2026-12-06T12:00:00.000Z",
    });
    for (const type of out.evidenceObjectTypes) assert.ok(EVIDENCE_OBJECT_TYPES.includes(type), `${control.controlKey} names ungatherable type ${type}`);
    assert.ok(out.frameworkRefs.length > 0, `${control.controlKey} carries at least one framework mapping reference`);
  }
});

test("the coverage notice carries the not-certification statement verbatim", () => {
  assert.match(COVERAGE_NOTICE, /not certification/);
  assert.match(COVERAGE_NOTICE, /mapping pointer/);
});
