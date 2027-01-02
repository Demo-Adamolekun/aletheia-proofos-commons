// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The verification-doorway companion sheet (Demo's design decision,
// 2027-01-01: the QR code rides on a separate UNSIGNED companion sheet).
//
// When an evidence package leaves the system, the person who receives
// it needs a way back to the verification surface. The package itself
// cannot carry that pointer: it is a single signed JSON document whose
// top-level members are exactly the verifier allowlist, so anything
// added inside it makes every genuine package fail verification. The
// companion sheet is the pointer, kept outside the record:
//
//   - it is generated from matter-level facts only (the institution
//     name and the matter reference) — never from, and never written
//     into, the package; generating it does not build an export, so
//     it records no export event and alters no package bytes;
//   - it carries the doorway QR code (the same pinned asset the
//     landing page shows, site/verify-qr.svg, read from the running
//     tree the way src/server/evidence-pack.ts reads its inputs), the
//     doorway address as visible text, and one instruction sentence;
//   - it is presentation material, not a document of record: the
//     layout is deliberately plain — no seal, no signature block, no
//     certificate styling — and the sheet states on its face that it
//     is not part of the signed record.
//
// WORDING: every user-facing sentence on the sheet is a named constant
// below (SHEET_*), staged in the follow-on PR body as AWAITING DEMO'S
// CONFIRMATION — the constants are the single place the wording lives,
// so a confirmation edit touches exactly these lines. The doorway URL
// and the visible link text are the strings Demo confirmed for the
// doorway itself (PR #485).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { packageRoot } from "../util.js";

/** The verification doorway the sheet points at. Pinned to the same
 *  URL as web/src/verify-url.ts (VERIFY_DOORWAY_URL) by
 *  tests/unit/verify-doorway.test.ts. */
const COMPANION_SHEET_DOORWAY_URL = "https://aletheiaproofos.com/verify";
/** The doorway address as visible text on the sheet (the confirmed
 *  landing-page link text). */
const COMPANION_SHEET_LINK_TEXT = "aletheiaproofos.com/verify";

// ---------------------------------------------------------------------------
// Staged wording — AWAITING DEMO'S CONFIRMATION (see PR body). One
// constant per sentence, English and Spanish, matching the product's
// two languages and the doorway page's own bilingual presentation.
// ---------------------------------------------------------------------------

const SHEET_HEADING_EN = "Check your copy";
const SHEET_HEADING_ES = "Revisa tu copia";
export const SHEET_INSTRUCTION_EN = "Scan this code with your phone to check that this copy is genuine.";
export const SHEET_INSTRUCTION_ES = "Escanee este código con su teléfono para comprobar que esta copia es auténtica.";
const SHEET_NO_PHONE_EN = "If you cannot scan the code, type this address into your browser:";
const SHEET_NO_PHONE_ES = "Si no puede escanear el código, escriba esta dirección en su navegador:";
const SHEET_BELONGS_EN = "This sheet goes with the evidence package for matter";
const SHEET_BELONGS_ES = "Esta hoja acompaña al paquete de evidencia del caso";
export const SHEET_NOT_RECORD_EN = "This sheet is not part of the signed record. It proves nothing by itself — the check it points to is what verifies your copy.";
const SHEET_NOT_RECORD_ES = "Esta hoja no forma parte del registro firmado. Por sí sola no prueba nada: la comprobación a la que apunta es lo que verifica su copia.";

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface CompanionSheetInput {
  institution: string;
  matterReference: string;
}

/**
 * Render the companion sheet as one standalone, print-ready HTML
 * document. `qrSvg` is the doorway QR asset's exact markup (see
 * loadDoorwayQrSvg) and is inlined so the sheet is a single file the
 * holder can save or print. Pure: the same input renders the same
 * sheet, and nothing about the evidence package is read or written.
 */
export function buildCompanionSheet(input: CompanionSheetInput, qrSvg: string): string {
  const institution = escapeHtml(input.institution);
  const reference = escapeHtml(input.matterReference);
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${SHEET_HEADING_EN} — ${reference}</title>
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; margin: 2rem auto; max-width: 34rem; padding: 0 1rem; color: #111; line-height: 1.5; }
  h1 { font-size: 1.4rem; margin: 0 0 0.25rem; }
  .institution { font-size: 1rem; margin: 0 0 1.5rem; }
  .qr { width: 11rem; height: 11rem; }
  .qr svg { width: 100%; height: 100%; }
  .instruction { font-size: 1.05rem; }
  .link { font-size: 1.15rem; font-weight: 600; }
  .belongs { margin-top: 1.5rem; }
  .not-record { margin-top: 1.5rem; font-size: 0.9rem; }
  @media print { body { margin: 1rem; } }
</style></head>
<body>
<p class="institution">${institution}</p>
<h1>${SHEET_HEADING_EN} · ${SHEET_HEADING_ES}</h1>
<p class="qr">${qrSvg}</p>
<p class="instruction">${SHEET_INSTRUCTION_EN}<br>${SHEET_INSTRUCTION_ES}</p>
<p>${SHEET_NO_PHONE_EN}<br>${SHEET_NO_PHONE_ES}<br><a class="link" href="${COMPANION_SHEET_DOORWAY_URL}">${COMPANION_SHEET_LINK_TEXT}</a></p>
<p class="belongs">${SHEET_BELONGS_EN} ${reference}.<br>${SHEET_BELONGS_ES} ${reference}.</p>
<p class="not-record">${SHEET_NOT_RECORD_EN}<br>${SHEET_NOT_RECORD_ES}</p>
</body>
</html>`;
}

/**
 * The doorway QR asset, read from the running tree (the same file the
 * landing page serves; its SHA-256 is pinned in
 * tests/unit/verify-doorway.test.ts, and the integration test for this
 * sheet asserts the served sheet embeds these exact bytes).
 */
function loadDoorwayQrSvg(root: string = packageRoot()): string {
  return readFileSync(join(root, "site", "verify-qr.svg"), "utf8");
}

/** Render the companion sheet for one matter, loading the pinned QR asset. */
export function renderCompanionSheet(input: CompanionSheetInput, root: string = packageRoot()): string {
  return buildCompanionSheet(input, loadDoorwayQrSvg(root));
}
