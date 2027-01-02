// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// The verification doorway, HTTP half: GET /verify — the QR code's
// target — is served the app shell with no session and no sign-in
// redirect, exactly like GET /. The server's static fallback serves
// every extensionless path as the shell (src/server/http/server.ts,
// serveStatic); the client then maps the /verify path to the public
// doorway page (web/src/App.tsx). This test pins the server half
// against a real server from the test harness (which serves dist/web,
// built before the test run by `npm test`).

import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestEnv } from "../helpers/harness.js";

test("doorway route: GET /verify serves the app shell without a session", async () => {
  const env = await startTestEnv();
  try {
    const root = await fetch(`${env.url}/`);
    assert.equal(root.status, 200, "the shell must serve at /");
    const rootBody = await root.text();

    for (const path of ["/verify", "/verify/"]) {
      const res = await fetch(`${env.url}${path}`);
      assert.equal(res.status, 200, `GET ${path} must serve the shell, not a sign-in or 404 response`);
      assert.match(res.headers.get("content-type") ?? "", /text\/html/, `GET ${path} must serve HTML`);
      const body = await res.text();
      assert.equal(body, rootBody, `GET ${path} must serve the same shell as GET /`);
      assert.ok(body.includes('id="root"'), `GET ${path} must serve the app shell`);
    }
  } finally {
    await env.close();
  }
});
