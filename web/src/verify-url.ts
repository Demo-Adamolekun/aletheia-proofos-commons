// The verification doorway: the short, memorable URL that opens the
// verification surface directly — no sign-in, no navigation. The QR
// code on the landing page (site/verify-qr.svg) encodes this URL, and
// tests/unit/verify-doorway.test.ts pins all three to each other.
//
// Routing: the app server serves the SPA shell for every extensionless
// path (src/server/http/server.ts, serveStatic), so /verify needs no
// server route; web/src/App.tsx maps the /verify path to the public
// doorway page (internal hash route #/doorway, so the console's
// #/verify page keeps its existing route) on load.
export const VERIFY_DOORWAY_PATH = "/verify";
export const VERIFY_DOORWAY_URL = "https://aletheiaproofos.com/verify";
