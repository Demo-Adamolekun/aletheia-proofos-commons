// Recovered event keys for the live demo (Defect 2 closure, 2026-12-25).
//
// The 2026-12-17 workspace sync replaced the key-service token and
// orphaned the two event keys that signed the demo's chains before it:
// the 2026-11-30 system-chain key and a second key that signed two
// matter events on 2026-12-04. PR #218 added the event-key-history
// mechanism that makes such keys publishable again, and the keys
// themselves were recovered on 2026-12-25 from the Replit workspace's
// own git history (the pre-sync token directories survive in commits
// 3ab356d and 5c1c836) by exporting each old token's public keys from a
// scratch key service and accepting only self-consistent entries.
// The 2026-11-30 key's entry is in the artifact below. The 2026-12-04
// key's is deliberately NOT: the public-key string in the recovery
// record is corrupt (42 characters, 31 bytes decoded — it fails its
// own fingerprint, and no corrected entry may be typed from a corrupt
// record). It must be re-exported from the 5c1c836 token during the
// deployment session and added then — see docs/DEMO_DEPLOYMENT.md §3a.
// A test below pins its absence so adding it is a deliberate change.
//
// One trap this file exists to keep shut: the deployment's history
// file had earlier been given a WRONG public key for the 2026-11-30
// keyId by hand transcription (one character: "…EkZ-Oly…" for the true
// "…EkZ-0ly…"). A fingerprint is the SHA-256 of the raw public key, so
// a wrong transcription is provable, not a matter of opinion — the
// recorded entry hashed to a different fingerprint than its own
// keyId, and all eight system-chain attestations failed against it
// (0/8). The artifact checked in at deploy/demo-recovered-event-keys.json
// carries the recovered entries; the tests below pin, for every entry
// in it, that fingerprint == SHA-256(raw public key) and keyId ==
// "ed25519:" + that hash's first 32 hex chars, and — decisively — that
// the eight 2026-11-30 system-chain attestations captured from the
// live deployment (tests/fixtures/system-chain-attestations-2026-11-30.json,
// copied verbatim from the 2026-12-24 live evidence-package snapshot)
// verify through verifyEnvelope against the recovered key, and fail
// against the mistranscribed one.
//
// The consuming path is exercised too: the artifact parses through
// readEventKeyHistory (the history-file reader), merges through
// mergeKeyMetadataForTrust (the trust merge behind the gate's
// eventTrust and every trusted publication), and round-trips through
// persistEventKeyHistory the way the operator step in
// docs/DEMO_DEPLOYMENT.md §3a applies it to the deployment's
// <keyDir>/event-key-history.json.
//
// The artifact also carries a THIRD entry, of a different kind: the
// demo's CURRENT live signing key (ed25519:0f489434…, provisioned at
// the 2026-12-17 token replacement), status active. The 2026-12-25
// republish proved the retired-key half of the fix live — the gate
// still refused every evaluation, because the key service restamps
// the LIVE key's validFrom at every start and nothing recorded its
// original window: restamped to 2026-12-25T13:39:34.904Z, the key's
// own earlier signatures fell outside its recorded window
// (SIGNED_OUTSIDE_KEY_VALIDITY, surfaced as MATTER_EVENT_BAD_SIGNATURE).
// This entry records the true window so the trust merge keeps the
// earliest validFrom and a restamp can no longer shadow it. Its
// validFrom rests on the 2026-12-24 click-depth audit (finding N1),
// which read the key's original stamp — 2026-12-17T07:31, the Dec 17
// demo sync — from the demo's own /api/meta before any restamp; the
// later values (2026-12-24T13:34:00.819Z, 2026-12-24T20:12:11Z,
// 2026-12-25T13:39:34.904Z) are all service-start restamps.
// PRECISION: the Dec 17 provisioning is documented to the minute,
// not the second; the shipped value is the start of the documented
// minute — safe by construction because the key did not exist before
// that minute and cannot have signed before it existed, so the bound
// can widen the window by under 60 seconds but can never exclude a
// genuine live-key signature. Never present it as a full-precision
// recorded timestamp.
//
// The restamp cure is tested at the merge/metadata level: the only
// real live-key signature in the captured evidence (the release
// signature in the 2026-12-24 live package snapshot, signed
// 2026-12-24T13:48:34.047Z) is a package manifest signature, not a
// verifyEnvelope envelope, so no envelope fixture exists for this
// key. What is pinned instead is the exact mechanism the gate relies
// on: mergeKeyMetadataForTrust(live entry carrying a later restamped
// validFrom, this history entry) yields the original window.

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sha256Hex } from "../../src/server/crypto/hash.js";
import {
  eventKeyHistoryPath,
  keyIdFor,
  mergeKeyMetadataForTrust,
  persistEventKeyHistory,
  readEventKeyHistory,
  type KeyMetadata,
} from "../../src/server/crypto/keystore.js";
import { verifyEnvelope, type Envelope } from "../../src/server/crypto/signing.js";

const ROOT =
  [join(import.meta.dirname, "..", "..", ".."), join(import.meta.dirname, "..", "..")].find((d) =>
    existsSync(join(d, "deploy", "demo-recovered-event-keys.json")),
  ) ?? join(import.meta.dirname, "..", "..");
const ARTIFACT = join(ROOT, "deploy", "demo-recovered-event-keys.json");
const FIXTURE = join(ROOT, "tests", "fixtures", "system-chain-attestations-2026-11-30.json");

const KEY1_ID = "ed25519:ee052ec7f64a96e7a5422c391c480015";
const KEY2_ID = "ed25519:5ec7f9a931667db35ec31615848a9eed";
const LIVE_ID = "ed25519:0f4894345a97350566806cc09b4b6276";
/** The live key's true original validFrom: the start of the documented minute, 2026-12-17T07:31 UTC (see header). */
const LIVE_VALID_FROM = "2026-12-17T07:31:00.000Z";
/** The validFrom the 2026-12-25 republish restamped onto the live key — the value that broke the gate. */
const LIVE_RESTAMPED_VALID_FROM = "2026-12-25T13:39:34.904Z";
/** The mistranscribed public key the deployment's history file carried: one character off, a different key. */
const KEY1_WRONG_PUBLIC = "MFCuujCoqcduaPoin5-aadQuEyXEhcfOEkZ-OlyH0Gc";

function artifactKeys(): KeyMetadata[] {
  return readEventKeyHistory(ARTIFACT);
}

test("recovered-keys artifact: every entry is self-consistent (fingerprint and keyId derive from the public key)", () => {
  const keys = artifactKeys();
  assert.ok(keys.length >= 1, "the artifact carries at least the recovered 2026-11-30 key");
  for (const k of keys) {
    const raw = Buffer.from(k.publicKey, "base64url");
    assert.equal(raw.length, 32, `${k.keyId}: raw public key is 32 bytes`);
    assert.equal(k.fingerprint, sha256Hex(raw), `${k.keyId}: fingerprint is the SHA-256 of the raw public key`);
    assert.equal(k.keyId, keyIdFor(raw), `${k.keyId}: keyId derives from the same hash`);
    if (k.keyId === LIVE_ID) {
      assert.equal(k.status, "active", `${k.keyId}: the live signing key's window entry is published active — it is the current key, not a recovered historical one`);
    } else {
      assert.equal(k.status, "retired", `${k.keyId}: a recovered historical key is published retired, never active`);
    }
    assert.equal(k.alg, "Ed25519");
  }
});

test("recovered 2026-11-30 key: the eight live system-chain attestations verify (8/8); the mistranscribed key fails them (0/8)", () => {
  const key1 = artifactKeys().find((k) => k.keyId === KEY1_ID);
  assert.ok(key1, "the artifact carries the recovered 2026-11-30 key");
  assert.equal(key1.validFrom, "2026-11-30T10:34:05.725Z", "the recorded validity window never moves (PR #222)");

  const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Record<string, Envelope<unknown>>;
  const attestations = Object.values(fixture);
  assert.equal(attestations.length, 8, "the fixture holds all eight system-chain attestations");
  for (const env of attestations) {
    assert.equal(env.signature.keyId, KEY1_ID, "every fixture attestation is signed by the recovered key");
    assert.deepEqual(
      verifyEnvelope(env, [key1]),
      { valid: true, reason: "OK" },
      `attestation seq ${(env.payload as { seq?: number }).seq} verifies against the recovered key`,
    );
    const wrong: KeyMetadata = { ...key1, publicKey: KEY1_WRONG_PUBLIC };
    assert.equal(
      verifyEnvelope(env, [wrong]).valid,
      false,
      "the mistranscribed key the history file carried must keep failing — that failure was the defect",
    );
  }
});

test("the 2026-12-04 key is absent until re-exported from its token (its recovery-record string is corrupt)", () => {
  const keys = artifactKeys();
  assert.equal(
    keys.find((k) => k.keyId === KEY2_ID),
    undefined,
    "no entry may be published for the Dec 4 key until its public key is re-exported and passes the self-consistency guard above",
  );
});

test("consuming path: trust merge and history round-trip publish the recovered keys with their recorded windows", () => {
  const keys = artifactKeys();
  const merged = mergeKeyMetadataForTrust([], keys);
  assert.deepEqual(
    merged.map((k) => k.keyId).sort(),
    keys.map((k) => k.keyId).sort(),
    "the trust merge behind eventTrust and the trusted publications carries every recovered key",
  );
  for (const k of keys) {
    const m = merged.find((x) => x.keyId === k.keyId);
    assert.equal(m?.publicKey, k.publicKey);
    assert.equal(m?.validFrom, k.validFrom, "the recorded validFrom survives the merge");
    assert.equal(m?.status, k.keyId === LIVE_ID ? "active" : "retired");
  }

  // The operator step, simulated: the recovered entries are merged into
  // a deployment history file and read back — the keys the gate then
  // trusts are byte-identical in public material and window.
  const dir = mkdtempSync(join(tmpdir(), "aletheia-recovered-keys-"));
  try {
    const path = eventKeyHistoryPath(dir);
    persistEventKeyHistory(path, keys, "test", "2026-12-25T00:00:00.000Z");
    const back = readEventKeyHistory(path);
    assert.deepEqual(back, keys, "the history round-trip preserves the recovered entries exactly");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("live signing key: the artifact records its true original window, and its public key hashes to its fingerprint", () => {
  const live = artifactKeys().find((k) => k.keyId === LIVE_ID);
  assert.ok(live, "the artifact carries the live signing key's window entry");
  const raw = Buffer.from(live.publicKey, "base64url");
  assert.equal(raw.length, 32, "raw public key is 32 bytes");
  assert.equal(live.fingerprint, sha256Hex(raw), "fingerprint is the SHA-256 of the raw public key");
  assert.equal(live.keyId, keyIdFor(raw), "keyId derives from the same hash");
  assert.equal(live.status, "active", "the live key is published active — this entry records a window, it does not retire the key");
  assert.equal(
    live.validFrom,
    LIVE_VALID_FROM,
    "the recorded window is the true original (start of the documented minute, 2026-12-17T07:31 UTC), never a restamp",
  );
  assert.equal(live.validUntil, null);
  assert.equal(live.revokedAt, null);
});

test("restamp cure (merge/metadata level): a restamped live entry merged with this history entry yields the original window", () => {
  // No verifyEnvelope fixture exists for the live key — its only
  // captured signature is a package manifest signature, not an
  // envelope (see header). This test therefore pins the merge
  // mechanism the gate's eventTrust actually relies on, which is
  // where the restamp did its damage.
  const history = artifactKeys().find((k) => k.keyId === LIVE_ID);
  assert.ok(history, "the artifact carries the live signing key's window entry");

  // The live entry exactly as the key service reported it after the
  // 2026-12-25 republish: same key, validFrom restamped to that morning.
  const restampedLive: KeyMetadata = { ...history, validFrom: LIVE_RESTAMPED_VALID_FROM };

  for (const merged of [
    mergeKeyMetadataForTrust([restampedLive], [history]),
    mergeKeyMetadataForTrust([history], [restampedLive]),
  ]) {
    const m = merged.find((k) => k.keyId === LIVE_ID);
    assert.ok(m, "the merged trust set carries the live key");
    assert.equal(m.validFrom, LIVE_VALID_FROM, "the earliest recorded validFrom wins, in either merge order (PR #222 semantics)");
    assert.equal(m.publicKey, history.publicKey, "public material is unchanged by the merge");
    assert.equal(m.status, "active", "the window merge never retires or revokes the live key");
    // The signature this cure exists for: the live key signed a
    // release package at 2026-12-24T13:48:34.047Z (the captured live
    // snapshot). Judged against the restamped window alone that
    // moment is BEFORE validFrom — SIGNED_OUTSIDE_KEY_VALIDITY, the
    // live failure. Against the merged window it is inside.
    const signedAt = Date.parse("2026-12-24T13:48:34.047Z");
    assert.ok(signedAt < Date.parse(LIVE_RESTAMPED_VALID_FROM), "the Dec 24 signature predates the restamped window — the defect, restated");
    assert.ok(signedAt >= Date.parse(m.validFrom), "the Dec 24 signature sits inside the merged (true) window");
  }
});
