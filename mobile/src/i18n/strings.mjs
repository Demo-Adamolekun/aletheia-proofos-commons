// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// strings.mjs — the app's access to the shared locale files.
//
// en.json / es.json in this directory are GENERATED from the web
// client's string sources by scripts/generate-i18n-json.mjs (see
// mobile/README.md — never hand-edit them; the drift gate is
// tests/unit/i18n-mobile.test.ts). This module is the first consumer:
// the Verify tab renders its verification flow from these tables in
// English or Spanish, so the app and the web console say the same
// thing in both languages, from one source.
//
// Lookup mirrors the web client's: the requested locale first, then
// English, then the key itself — a missing string is visible, never
// silently blank. `{placeholder}` parameters are substituted the same
// way the web client's t() substitutes them.

import en from "./en.json";
import es from "./es.json";

const TABLES = { en: en.strings, es: es.strings };

export const LOCALES = ["en", "es"];

export function translate(locale, key, params) {
  const table = TABLES[locale] ?? TABLES.en;
  let s = table[key] ?? TABLES.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      s = s.split(`{${k}}`).join(String(v));
    }
  }
  return s;
}
