// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The verification doorway (Demo's build order, 2027-01-01): the short
// URL https://aletheiaproofos.com/verify opens the verification surface
// directly — no sign-in — where a person pastes or opens a sealed
// evidence package and reads the verdict. This test pins:
//
//   doorway URL  web/src/verify-url.ts, the landing page link and the
//                QR code on the landing page all name the same URL,
//                and the QR image is byte-for-byte the code generated
//                for that URL (SHA-256 pin; the code was additionally
//                decoded with an independent decoder, ZXing, at build
//                time and read back as exactly this URL);
//   paste flow   the exact parse path the doorway's paste box uses
//                (decodeEvidenceBytes + parseEvidenceJson, the strict
//                evidence-JSON reader) accepts the flagship sample's
//                text and the core verifier returns VALID for it;
//   tamper       the same pasted text with one character of the
//                manifest signature changed is rejected, with the
//                manifest.signature check in error.
//
// The /verify HTTP route itself (the app shell served with no session)
// is pinned in tests/integration/verify-doorway.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeEvidenceBytes, parseEvidenceJson, verifyPackage } from "../../core/verify-core.js";
import { packageRoot } from "../../src/server/app.js";

const ROOT = packageRoot();
const readText = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const readJson = (rel: string) => JSON.parse(readText(rel));

const DOORWAY_URL = "https://aletheiaproofos.com/verify";
// SHA-256 of site/verify-qr.svg as generated (segno, error level M,
// scale 4, border 2) for DOORWAY_URL. Regenerate and re-pin only when
// the doorway URL itself changes.
const QR_SVG_SHA256 = "a383c9fb916a9e26ff9455ec0a907c2a461cf22b099ccb687c8a295ad8fbea74";

const flagshipText = readText("tests/fixtures/flagship/flagship-package.json");
const flagshipKeys = readJson("tests/fixtures/flagship/flagship-trusted-keys.json");
const PIN = readJson("tests/fixtures/tsa/manifest.json").fingerprints.rootCa as string;

/** The doorway paste path: text in, strict evidence JSON out. */
function parsePasted(text: string): unknown {
  return parseEvidenceJson(decodeEvidenceBytes(new TextEncoder().encode(text)));
}

test("doorway URL: the client constant, the landing page and the QR code agree", () => {
  const verifyUrl = readText("web/src/verify-url.ts");
  assert.ok(verifyUrl.includes(`VERIFY_DOORWAY_URL = "${DOORWAY_URL}"`), "web/src/verify-url.ts must name the doorway URL");
  assert.ok(verifyUrl.includes('VERIFY_DOORWAY_PATH = "/verify"'), "web/src/verify-url.ts must name the doorway path");

  const landing = readText("site/index.html");
  assert.ok(landing.includes(`href="${DOORWAY_URL}"`), "site/index.html must link the doorway URL");
  assert.ok(landing.includes('src="verify-qr.svg"'), "site/index.html must show the doorway QR code");

  const qr = readFileSync(join(ROOT, "site", "verify-qr.svg"));
  assert.equal(createHash("sha256").update(qr).digest("hex"), QR_SVG_SHA256, "site/verify-qr.svg must be the QR code generated for the doorway URL");
});

test("doorway routing: the app shell maps the /verify path to the public doorway, not the sign-in wall", () => {
  const app = readText("web/src/App.tsx");
  assert.ok(app.includes('window.location.pathname === "/verify"'), "App.tsx must recognise the /verify path on load");
  assert.ok(app.includes('path === "/doorway"'), "App.tsx must render the doorway as a public route (before the session gate)");
  const doorwayAt = app.indexOf('path === "/doorway"');
  const sessionGateAt = app.indexOf("if (!session.user)");
  assert.ok(doorwayAt !== -1 && sessionGateAt !== -1 && doorwayAt < sessionGateAt, "the doorway branch must come before the sign-in branch");
});

test("companion sheet: the server module names the same doorway URL and embeds the pinned QR asset", () => {
  const sheet = readText("src/server/proofspine/companion-sheet.ts");
  assert.ok(sheet.includes(`COMPANION_SHEET_DOORWAY_URL = "${DOORWAY_URL}"`), "companion-sheet.ts must name the doorway URL");
  assert.ok(sheet.includes('COMPANION_SHEET_LINK_TEXT = "aletheiaproofos.com/verify"'), "companion-sheet.ts must show the doorway address as the visible link text");
  assert.ok(sheet.includes('"site", "verify-qr.svg"'), "companion-sheet.ts must load the pinned site/verify-qr.svg asset rather than a second QR copy");
});

test("doorway paste flow: the flagship sample pasted as text verifies VALID", async () => {
  const pkg = parsePasted(flagshipText);
  const report = await verifyPackage(pkg, { trustedKeys: structuredClone(flagshipKeys), tsaRootFingerprint: PIN, failClosed: true });
  assert.equal(report.valid, true, report.checks.filter((c) => c.severity === "error").map((c) => `${c.id}: ${c.message}`).join("\n"));
});

test("doorway paste flow: one changed character in the pasted text is rejected", async () => {
  const parsed = parsePasted(flagshipText) as { manifest: { signature: { value: string } } };
  const sig = parsed.manifest.signature.value;
  const at = flagshipText.indexOf(sig);
  assert.ok(at > 0, "the manifest signature must appear verbatim in the package text");
  const flipped = `${sig.startsWith("A") ? "B" : "A"}${sig.slice(1)}`;
  const tamperedText = `${flagshipText.slice(0, at)}${flipped}${flagshipText.slice(at + sig.length)}`;
  const tampered = parsePasted(tamperedText);
  const report = await verifyPackage(tampered, { trustedKeys: structuredClone(flagshipKeys), tsaRootFingerprint: PIN, failClosed: true });
  assert.equal(report.valid, false, "a one-character change to the pasted package must be rejected");
  assert.ok(
    report.checks.some((c) => c.severity === "error" && c.id === "manifest.signature"),
    `the rejection must name manifest.signature (got: ${report.checks.filter((c) => c.severity === "error").map((c) => c.id).join(", ")})`,
  );
});
