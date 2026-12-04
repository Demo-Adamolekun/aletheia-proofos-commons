#!/usr/bin/env node
/**
 * ProofSpine offline verifier — JavaScript.
 *
 * Checks a ProofSpine evidence package, or a single-record inclusion proof,
 * with nothing but this file, Node.js and the public keys you choose to
 * trust: no server, no database, no private key, no dependencies. It shares
 * no code with the server, and the Python verifier
 * (verifiers/python/proofspine_verify.py) is written separately again: the
 * two must agree exactly on which checks pass and which fail.
 *
 *   node proofspine-verify.mjs FILE... --trust TRUST.json
 *        [--revocations CURRENT-REVOCATION-LIST.json] [--fail-closed] [--json]
 *
 * Exit status: 0 verified (gaps allowed unless --fail-closed), 1 a check
 * failed, 2 usage error.
 */
import { createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const VERIFIER = 'proofspine-verify (JavaScript) 1.0.0';

// ── Record formats: byte-identical to src/server/proofspine/schemas.json ────
// BEGIN SCHEMAS
const SCHEMAS = JSON.parse(`
{
  "Envelope": {"object": {"body": "obj", "signature": {"object": {"alg": {"const": "Ed25519"}, "keyId": "str", "value": "hex128"}}}},
  "TrustedKey": {"object": {"keyId": "str", "publicKey": "hex64", "purposes": {"list": {"enum": ["records", "revocations"]}}}},
  "TrustFile": {"object": {"format": {"const": "proofspine-trust/1"}, "keys": {"list": {"ref": "TrustedKey"}}}},
  "Rule": {"object": {"actionKind": "str", "minApprovals": "posint", "requireConsent": "bool", "requireRedactionReview": "bool"}},
  "Policy": {"object": {"type": {"const": "Policy"}, "version": {"const": 1}, "policyId": "str", "revision": "posint", "status": {"enum": ["draft", "active", "retired"]}, "rules": {"list": {"ref": "Rule"}}}},
  "DocumentRef": {"object": {"name": "str", "commitment": "hash"}},
  "Adoption": {"object": {"recommendationId": "str", "advisor": "str", "advisoryOnly": {"const": true}}},
  "ProtectedAction": {"object": {"type": {"const": "ProtectedAction"}, "version": {"const": 1}, "actionId": "str", "matterId": "str", "kind": "str", "proposerId": "str", "summary": "text", "recipient": "str", "documents": {"list": {"ref": "DocumentRef"}}, "adoptedFrom": {"nullable": {"ref": "Adoption"}}}},
  "Approval": {"object": {"type": {"const": "Approval"}, "version": {"const": 1}, "approvalId": "str", "actionId": "str", "actionHash": "hash", "approverId": "str", "approvedAt": "time"}},
  "Consent": {"object": {"type": {"const": "Consent"}, "version": {"const": 1}, "consentId": "str", "matterId": "str", "subjectId": "str", "purpose": "str", "grantedAt": "time", "expiresAt": "time"}},
  "RedactionReview": {"object": {"type": {"const": "RedactionReview"}, "version": {"const": 1}, "reviewId": "str", "actionId": "str", "actionHash": "hash", "reviewerId": "str", "outcome": {"enum": ["approved", "changes_required"]}, "reviewedAt": "time"}},
  "Revocation": {"object": {"type": {"const": "Revocation"}, "version": {"const": 1}, "revocationId": "str", "targetHash": "hash", "reason": "text", "revokedBy": "str", "revokedAt": "time"}},
  "Document": {"object": {"type": {"const": "Document"}, "version": {"const": 1}, "name": "str", "salt": "hex64", "content": "text"}},
  "MatterSnapshot": {"object": {"matterId": "str", "status": "str"}},
  "GateInput": {"object": {"now": "time", "registeredPolicyHash": "hash", "policy": {"ref": "Policy"}, "matter": {"ref": "MatterSnapshot"}, "action": {"ref": "ProtectedAction"}, "approvals": {"list": {"ref": "Approval"}}, "consents": {"list": {"ref": "Consent"}}, "redactionReviews": {"list": {"ref": "RedactionReview"}}, "revocations": {"list": {"ref": "Revocation"}}, "executionCount": "int"}},
  "GateInputRefs": {"object": {"now": "time", "registeredPolicyHash": "hash", "policy": "hash", "matter": {"ref": "MatterSnapshot"}, "action": "hash", "approvals": {"list": "hash"}, "consents": {"list": "hash"}, "redactionReviews": {"list": "hash"}, "revocations": {"list": "hash"}, "executionCount": "int"}},
  "CheckResult": {"object": {"id": "str", "pass": "bool", "reason": "str"}},
  "ReleaseGateEvaluation": {"object": {"type": {"const": "ReleaseGateEvaluation"}, "version": {"const": 1}, "evaluationId": "str", "decisionFunction": {"const": "release-gate/1"}, "matterId": "str", "actionId": "str", "inputs": {"ref": "GateInputRefs"}, "decision": {"enum": ["PERMIT", "DENY"]}, "checks": {"list": {"ref": "CheckResult"}}}},
  "ReplayVerification": {"object": {"type": {"const": "ReplayVerification"}, "version": {"const": 1}, "evaluation": "hash", "decisionFunction": {"const": "release-gate/1"}, "replayedAt": "time", "reproduced": "bool", "decision": {"enum": ["PERMIT", "DENY"]}}},
  "MatterEvent": {"object": {"type": {"const": "MatterEvent"}, "version": {"const": 1}, "matterId": "str", "actionId": "str", "seq": "posint", "from": {"nullable": "state"}, "to": "state", "actorId": "str", "at": "time", "refs": {"list": "hash"}, "prevHash": "hash"}},
  "MatterLedgerRecord": {"object": {"type": {"const": "MatterLedgerRecord"}, "version": {"const": 1}, "matterId": "str", "actionId": "str", "head": "hash", "eventCount": "posint", "state": "state", "recordedAt": "time"}},
  "ManifestEntry": {"object": {"path": "str", "hash": "hash"}},
  "VerificationManifest": {"object": {"type": {"const": "VerificationManifest"}, "version": {"const": 1}, "packageId": "str", "matterId": "str", "actionId": "str", "createdAt": "time", "disclosure": {"enum": ["full", "hashes-only"]}, "revocationList": {"object": {"hash": "hash", "sequence": "int"}}, "entries": {"list": {"ref": "ManifestEntry"}}, "merkleRoot": "hash"}},
  "ExportReceipt": {"object": {"type": {"const": "ExportReceipt"}, "version": {"const": 1}, "packageId": "str", "manifest": "hash", "merkleRoot": "hash", "entryCount": "int", "revocationList": "hash", "exportedBy": "str", "recipient": "str", "exportedAt": "time"}},
  "RevokedKey": {"object": {"keyId": "str", "revokedAt": "time", "reason": "text"}},
  "RevokedRecord": {"object": {"hash": "hash", "revokedAt": "time", "reason": "text"}},
  "RevocationList": {"object": {"type": {"const": "RevocationList"}, "version": {"const": 1}, "sequence": "int", "issuedAt": "time", "revokedKeys": {"list": {"ref": "RevokedKey"}}, "revokedRecords": {"list": {"ref": "RevokedRecord"}}}},
  "Package": {"object": {"format": {"const": "proofspine-evidence/1"}, "manifest": "obj", "receipt": "obj", "revocationList": "obj", "entries": "obj"}},
  "InclusionProof": {"object": {"format": {"const": "proofspine-inclusion/1"}, "receipt": "obj", "path": "str", "record": "any", "leafIndex": "int", "auditPath": {"list": "hash"}}}
}
`);
// END SCHEMAS

const PATHS = {
  gate: 'records/release-gate-evaluation.json',
  replay: 'records/replay-verification.json',
  ledger: 'records/matter-ledger-record.json',
};
const GENESIS = `sha256:${'0'.repeat(64)}`;
const DECISION_FUNCTION = 'release-gate/1';
const MAX_DEPTH = 32;

// The authorization state machine: every edge, and nothing else.
const TRANSITIONS = new Map([
  ['draft', ['evidence_pending']],
  ['evidence_pending', ['evaluation_pending']],
  ['evaluation_pending', ['authorized', 'denied', 'revoked']],
  ['authorized', ['executing', 'revoked']],
  ['executing', ['executed', 'failed']],
  ['executed', ['released']],
  ['released', ['verified']],
  ['verified', []],
  ['denied', []],
  ['failed', []],
  ['revoked', []],
]);

// ── JSON, canonical form, hashing ───────────────────────────────────────────

function parseJson(bytes) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return { ok: false, why: 'not valid UTF-8' };
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, why: 'not valid JSON' };
  }
  if (hasDuplicateKey(text)) return { ok: false, why: 'an object has the same key twice' };
  if (tooDeep(value, 0)) return { ok: false, why: `nested deeper than ${MAX_DEPTH}` };
  return { ok: true, value };
}

/**
 * JSON.parse keeps the last of two equal keys and other readers keep the
 * first, so a document with both could show one thing and verify another.
 * Runs on text JSON.parse has already accepted.
 */
function hasDuplicateKey(text) {
  const open = []; // per open container: the keys seen, or null for an array
  let atKey = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      if (atKey) {
        const keys = open[open.length - 1];
        const key = JSON.parse(text.slice(i, end + 1));
        if (keys.has(key)) return true;
        keys.add(key);
        atKey = false;
      }
      i = end;
    } else if (ch === '{') {
      open.push(new Set());
      atKey = true;
    } else if (ch === '[') {
      open.push(null);
    } else if (ch === '}' || ch === ']') {
      open.pop();
    } else if (ch === ',') {
      atKey = open[open.length - 1] !== null;
    }
  }
  return false;
}

function tooDeep(value, level) {
  if (typeof value !== 'object' || value === null) return false;
  if (level >= MAX_DEPTH) return true;
  return (Array.isArray(value) ? value : Object.values(value)).some((child) => tooDeep(child, level + 1));
}

function canonicalize(value, level = 0) {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isSafeInteger(value)) throw new Error('not a safe integer');
      return String(value);
    case 'string':
      return quote(value);
    case 'object':
      if (level >= MAX_DEPTH) throw new Error('nested too deeply');
      if (Array.isArray(value)) return `[${value.map((item) => canonicalize(item, level + 1)).join(',')}]`;
      return `{${Object.keys(value)
        .sort()
        .map((key) => `${quote(key)}:${canonicalize(value[key], level + 1)}`)
        .join(',')}}`;
    default:
      throw new Error(`no canonical form for ${typeof value}`);
  }
}

function quote(text) {
  if (!text.isWellFormed()) throw new Error('lone surrogate');
  return JSON.stringify(text);
}

const sha256 = (...parts) => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest();
};
const hashOf = (value) => `sha256:${sha256(canonicalize(value)).toString('hex')}`;
function tryHash(value) {
  try {
    return hashOf(value);
  } catch {
    return null;
  }
}
/** Sorted by UTF-16 code units, the order canonical JSON uses. */
const sortedPaths = (paths) => [...paths].sort();

// ── Schemas ─────────────────────────────────────────────────────────────────

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.isWellFormed();
const pattern = (re) => (v) => typeof v === 'string' && re.test(v);
const PRIMITIVES = {
  str: (v) => isText(v) && v.length > 0,
  text: isText,
  int: (v) => Number.isSafeInteger(v) && v >= 0,
  posint: (v) => Number.isSafeInteger(v) && v >= 1,
  bool: (v) => typeof v === 'boolean',
  hash: pattern(/^sha256:[0-9a-f]{64}$/),
  hex64: pattern(/^[0-9a-f]{64}$/),
  hex128: pattern(/^[0-9a-f]{128}$/),
  time: pattern(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/),
  state: (v) => typeof v === 'string' && TRANSITIONS.has(v),
  obj: isObject,
  any: () => true,
};

function conforms(value, spec) {
  if (typeof spec === 'string') return PRIMITIVES[spec](value);
  if ('ref' in spec) return conforms(value, SCHEMAS[spec.ref]);
  if ('const' in spec) return value === spec.const;
  if ('enum' in spec) return typeof value === 'string' && spec.enum.includes(value);
  if ('nullable' in spec) return value === null || conforms(value, spec.nullable);
  if ('list' in spec) return Array.isArray(value) && value.every((item) => conforms(item, spec.list));
  const fields = Object.keys(spec.object);
  return (
    isObject(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field) && conforms(value[field], spec.object[field]))
  );
}
const conformsTo = (value, schema) => conforms(value, SCHEMAS[schema]);

// ── Keys and signatures ─────────────────────────────────────────────────────

export class UsageError extends Error {}

const keyIdOf = (publicKeyHex) => `ed25519:${sha256(Buffer.from(publicKeyHex, 'hex')).toString('hex').slice(0, 16)}`;

// A trusted key must be the canonical encoding of a curve point of large
// order. A small-order key such as the identity point verifies forged
// signatures, and OpenSSL accepts non-canonical encodings that the Python
// verifier does not, so both verifiers refuse such keys when loading trust.
const P = (1n << 255n) - 19n;
const modP = (n) => ((n % P) + P) % P;
function powP(base, exponent) {
  let result = 1n;
  let b = modP(base);
  for (let e = exponent; e > 0n; e >>= 1n) {
    if (e & 1n) result = (result * b) % P;
    b = (b * b) % P;
  }
  return result;
}
const CURVE_D = modP(-121665n * powP(121666n, P - 2n));
const SQRT_M1 = powP(2n, (P - 1n) / 4n);
const SMALL_ORDER = new Set([
  '0100000000000000000000000000000000000000000000000000000000000000',
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  '0000000000000000000000000000000000000000000000000000000000000000',
  '0000000000000000000000000000000000000000000000000000000000000080',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85',
]);

function isUsablePublicKey(publicKeyHex) {
  if (SMALL_ORDER.has(publicKeyHex)) return false;
  const bigEndian = Buffer.from(publicKeyHex, 'hex').reverse();
  const sign = bigEndian[0] >> 7;
  bigEndian[0] &= 0x7f;
  const y = BigInt(`0x${bigEndian.toString('hex')}`);
  if (y >= P) return false;
  const x2 = modP((y * y - 1n) * powP(CURVE_D * y * y + 1n, P - 2n));
  if (x2 === 0n) return sign === 0;
  let x = powP(x2, (P + 3n) / 8n);
  if (modP(x * x - x2) !== 0n) x = modP(x * SQRT_M1);
  return modP(x * x - x2) === 0n;
}

/** The keys you choose to trust, by key id. */
export function loadTrust(bytes) {
  const parsed = parseJson(bytes);
  if (!parsed.ok || !conformsTo(parsed.value, 'TrustFile')) throw new UsageError('the trust file is not a proofspine-trust/1 document');
  const trust = new Map();
  for (const key of parsed.value.keys) {
    if (keyIdOf(key.publicKey) !== key.keyId) throw new UsageError(`trust file: ${key.keyId} does not match its public key`);
    if (!isUsablePublicKey(key.publicKey)) throw new UsageError(`trust file: ${key.keyId} is not a usable Ed25519 public key`);
    trust.set(key.keyId, { publicKey: key.publicKey, purposes: new Set(key.purposes) });
  }
  return trust;
}

function ed25519Verify(publicKeyHex, message, signatureHex) {
  try {
    const x = Buffer.from(publicKeyHex, 'hex').toString('base64url');
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
    return cryptoVerify(null, message, key, Buffer.from(signatureHex, 'hex'));
  } catch {
    return false;
  }
}

/** Check one signed record. `body` is returned whenever it is well formed, even if the signature fails. */
function checkSigned(envelope, type, purpose, trust, revokedKeys) {
  if (envelope === undefined) return { ok: false, body: null, detail: 'missing' };
  if (!conformsTo(envelope, 'Envelope')) return { ok: false, body: null, detail: 'not a signed record' };
  const body = envelope.body;
  if (!conformsTo(body, type)) return { ok: false, body: null, detail: `not a well-formed ${type}` };
  const { keyId, value } = envelope.signature;
  const key = trust.get(keyId);
  if (key === undefined) return { ok: false, body, detail: `signed by ${keyId}, which you do not trust` };
  if (!key.purposes.has(purpose)) return { ok: false, body, detail: `${keyId} is not trusted to sign ${purpose}` };
  if (revokedKeys.has(keyId)) return { ok: false, body, detail: `signing key ${keyId} has been revoked` };
  if (!ed25519Verify(key.publicKey, Buffer.from(canonicalize(body), 'utf8'), value)) {
    return { ok: false, body, detail: 'signature does not verify' };
  }
  return { ok: true, body, detail: `signed by ${keyId}` };
}

function checkCurrentRevocations(bytes, trust, boundList) {
  if (bytes === null) {
    return { status: 'gap', list: null, detail: 'no current revocation list supplied (--revocations); revocations after export are not checked' };
  }
  const parsed = parseJson(bytes);
  if (!parsed.ok) return { status: 'fail', list: null, detail: `supplied revocation list: ${parsed.why}` };
  const list = checkSigned(parsed.value, 'RevocationList', 'revocations', trust, new Set());
  if (!list.ok) return { status: 'fail', list: null, detail: `supplied revocation list: ${list.detail}` };
  if (boundList !== null && list.body.sequence < boundList.sequence) {
    return { status: 'fail', list: null, detail: `supplied revocation list (sequence ${list.body.sequence}) is older than the package's (${boundList.sequence})` };
  }
  return { status: 'pass', list: list.body, detail: `checked against revocation list sequence ${list.body.sequence}` };
}

// ── Merkle tree (RFC 6962 hashing, RFC 9162 inclusion proofs) ───────────────

const leafHashOf = (entry) => sha256(Buffer.of(0), Buffer.from(canonicalize({ hash: entry.hash, path: entry.path }), 'utf8'));

function treeHash(leaves) {
  if (leaves.length === 0) return sha256();
  if (leaves.length === 1) return leaves[0];
  let k = 1;
  while (k * 2 < leaves.length) k *= 2;
  return sha256(Buffer.of(1), treeHash(leaves.slice(0, k)), treeHash(leaves.slice(k)));
}

function inclusionHolds(leaf, index, size, path, root) {
  if (index >= size) return false;
  let fn = index;
  let sn = size - 1;
  let r = leaf;
  for (const p of path) {
    if (sn === 0) return false;
    if (fn % 2 === 1 || fn === sn) {
      r = sha256(Buffer.of(1), p, r);
      while (fn % 2 === 0 && fn !== 0) {
        fn = Math.floor(fn / 2);
        sn = Math.floor(sn / 2);
      }
    } else {
      r = sha256(Buffer.of(1), r, p);
    }
    fn = Math.floor(fn / 2);
    sn = Math.floor(sn / 2);
  }
  return sn === 0 && r.equals(root);
}

// ── The release gate, release-gate/1 (this verifier's own copy, for replay) ─

const GATE_CHECKS = [
  'policy_active_and_intact',
  'rule_permits_action_kind',
  'matter_open',
  'action_unchanged_since_approval',
  'action_not_already_run',
  'distinct_approvals_sufficient',
  'proposer_not_approver',
  'consent_in_order',
  'redaction_review_in_order',
];
const OK = [true, 'ok'];
const NOT_REQUIRED = [true, 'not_required'];
const fail = (reason) => [false, reason];

const GATE = {
  policy_active_and_intact: ({ input }) =>
    hashOf(input.policy) !== input.registeredPolicyHash
      ? fail('policy_hash_mismatch')
      : input.policy.status !== 'active'
        ? fail('policy_not_active')
        : OK,
  rule_permits_action_kind: ({ rule }) => (rule === null ? fail('no_rule_for_action_kind') : OK),
  matter_open: ({ input }) =>
    input.matter.matterId !== input.action.matterId
      ? fail('matter_mismatch')
      : input.matter.status !== 'open'
        ? fail('matter_not_open')
        : OK,
  action_unchanged_since_approval: ({ approvals, actionHash }) =>
    approvals.some((a) => a.actionHash !== actionHash) ? fail('approved_version_differs') : OK,
  action_not_already_run: ({ input }) => (input.executionCount !== 0 ? fail('already_executed') : OK),
  distinct_approvals_sufficient: ({ input, rule, approvals, actionHash }) => {
    if (rule === null) return fail('no_rule_for_action_kind');
    const approvers = new Set(
      approvals.filter((a) => a.actionHash === actionHash && a.approverId !== input.action.proposerId).map((a) => a.approverId),
    );
    return approvers.size >= rule.minApprovals ? OK : fail('insufficient_distinct_approvals');
  },
  proposer_not_approver: ({ input, approvals }) =>
    approvals.some((a) => a.approverId === input.action.proposerId) ? fail('proposer_approved_own_action') : OK,
  consent_in_order: ({ input, rule, isLive }) => {
    if (rule === null) return fail('no_rule_for_action_kind');
    if (!rule.requireConsent) return NOT_REQUIRED;
    const { action, now } = input;
    const candidates = input.consents.filter((c) => c.matterId === action.matterId && c.purpose === action.kind);
    if (candidates.length === 0) return fail('consent_missing');
    const live = candidates.filter(isLive);
    if (live.length === 0) return fail('consent_revoked');
    return live.some((c) => c.grantedAt <= now && now < c.expiresAt) ? OK : fail('consent_not_current');
  },
  redaction_review_in_order: ({ input, rule, isLive, actionHash }) => {
    if (rule === null) return fail('no_rule_for_action_kind');
    if (!rule.requireRedactionReview) return NOT_REQUIRED;
    const reviews = input.redactionReviews.filter((r) => r.actionId === input.action.actionId && isLive(r));
    if (reviews.length === 0) return fail('redaction_review_missing');
    const current = reviews.filter((r) => r.actionHash === actionHash);
    if (current.length === 0) return fail('redaction_review_stale');
    return current.every((r) => r.outcome === 'approved') ? OK : fail('redaction_review_not_approved');
  },
};

function attempt(check) {
  try {
    return check();
  } catch {
    return fail('internal_error');
  }
}

export function evaluateGate(input) {
  const checks = [];
  const record = (id, [pass, reason]) => checks.push({ id, pass, reason });
  record('inputs_well_formed', attempt(() => (conformsTo(input, 'GateInput') ? OK : fail('malformed_inputs'))));
  if (!checks[0].pass) return { decision: 'DENY', checks };
  let context;
  try {
    const revoked = new Set(input.revocations.map((r) => r.targetHash));
    const isLive = (rec) => !revoked.has(hashOf(rec));
    context = {
      input,
      actionHash: hashOf(input.action),
      rule: input.policy.rules.find((r) => r.actionKind === input.action.kind) ?? null,
      approvals: input.approvals.filter((a) => a.actionId === input.action.actionId && isLive(a)),
      isLive,
    };
  } catch {
    record('internal_error', fail('internal_error'));
    return { decision: 'DENY', checks };
  }
  for (const id of GATE_CHECKS) record(id, attempt(() => GATE[id](context)));
  return { decision: checks.every((c) => c.pass) ? 'PERMIT' : 'DENY', checks };
}

// ── Package verification ────────────────────────────────────────────────────

function summarize(problems) {
  return problems.length <= 2 ? problems.join('; ') : `${problems.slice(0, 2).join('; ')} (and ${problems.length - 2} more)`;
}

function finish(kind, checks, subject, failClosed) {
  const final = failClosed
    ? checks.map((c) => (c.status === 'gap' ? { ...c, status: 'fail', detail: `fail-closed: ${c.detail}` } : c))
    : checks;
  const status = final.some((c) => c.status === 'fail') ? 'fail' : final.some((c) => c.status === 'gap') ? 'gaps' : 'pass';
  return { verifier: VERIFIER, kind, status, failClosed, subject, checks: final };
}

export function verifyPackage(bytes, trust, { revocations = null, failClosed = false } = {}) {
  const checks = [];
  const add = (id, status, detail) => checks.push({ id, status, detail });

  const parsed = parseJson(bytes);
  if (!parsed.ok || !conformsTo(parsed.value, 'Package')) {
    add('package.parse', 'fail', parsed.ok ? 'not a proofspine-evidence/1 package' : parsed.why);
    return finish('package', checks, null, failClosed);
  }
  const pkg = parsed.value;
  const entries = new Map(Object.entries(pkg.entries));
  add('package.parse', 'pass', `${entries.size} entries`);

  // Content index: every entry by its hash (the first path in canonical order wins).
  const byHash = new Map();
  for (const path of sortedPaths(entries.keys())) {
    const hash = tryHash(entries.get(path));
    if (hash !== null && !byHash.has(hash)) byHash.set(hash, { path, value: entries.get(path) });
  }
  const resolve = (ref, type) => {
    const entry = byHash.get(ref);
    return entry !== undefined && isObject(entry.value) && entry.value.type === type ? entry.value : null;
  };

  // The revocation list bound into the package, and the current one you supply.
  const bound = checkSigned(pkg.revocationList, 'RevocationList', 'revocations', trust, new Set());
  add('revocation_list.signature', bound.ok ? 'pass' : 'fail', bound.detail);
  const current = checkCurrentRevocations(revocations, trust, bound.ok ? bound.body : null);
  add('revocation_list.current', current.status, current.detail);
  const revokedKeys = new Set();
  const revokedRecords = new Set();
  for (const list of [bound.ok ? bound.body : null, current.list]) {
    if (list === null) continue;
    for (const k of list.revokedKeys) revokedKeys.add(k.keyId);
    for (const r of list.revokedRecords) revokedRecords.add(r.hash);
  }

  // The manifest: every entry, the Merkle root, the revocation-list binding.
  const manifest = checkSigned(pkg.manifest, 'VerificationManifest', 'records', trust, revokedKeys);
  add('manifest.signature', manifest.ok ? 'pass' : 'fail', manifest.detail);
  const mb = manifest.body;
  const revocationListHash = tryHash(pkg.revocationList);

  if (mb === null) add('manifest.revocation_binding', 'fail', 'manifest unreadable');
  else if (mb.revocationList.hash !== revocationListHash) add('manifest.revocation_binding', 'fail', 'the revocation list is not the one bound into the manifest');
  else if (bound.body === null || mb.revocationList.sequence !== bound.body.sequence) add('manifest.revocation_binding', 'fail', 'revocation list sequence differs from the manifest');
  else add('manifest.revocation_binding', 'pass', `bound to revocation list sequence ${mb.revocationList.sequence}`);

  if (mb === null) add('manifest.entries', 'fail', 'manifest unreadable');
  else {
    const problems = [];
    const listed = mb.entries.map((e) => e.path);
    for (let i = 1; i < listed.length; i++) {
      if (!(listed[i - 1] < listed[i])) {
        problems.push('entries are not in canonical order');
        break;
      }
    }
    for (const entry of mb.entries) {
      if (!entries.has(entry.path)) problems.push(`missing ${entry.path}`);
      else if (tryHash(entries.get(entry.path)) !== entry.hash) problems.push(`changed ${entry.path}`);
    }
    const listedSet = new Set(listed);
    for (const path of sortedPaths(entries.keys())) if (!listedSet.has(path)) problems.push(`unlisted ${path}`);
    add('manifest.entries', problems.length ? 'fail' : 'pass', problems.length ? summarize(problems) : `${listed.length} entries match their hashes`);
  }

  if (mb === null) add('manifest.merkle_root', 'fail', 'manifest unreadable');
  else {
    const root = `sha256:${treeHash(mb.entries.map(leafHashOf)).toString('hex')}`;
    add('manifest.merkle_root', root === mb.merkleRoot ? 'pass' : 'fail', root === mb.merkleRoot ? 'Merkle root recomputed' : 'Merkle root does not match the entries');
  }

  // The export receipt.
  const receipt = checkSigned(pkg.receipt, 'ExportReceipt', 'records', trust, revokedKeys);
  add('receipt.signature', receipt.ok ? 'pass' : 'fail', receipt.detail);
  const rb = receipt.body;
  if (rb === null || mb === null) add('receipt.binding', 'fail', 'receipt or manifest unreadable');
  else {
    const problems = [];
    if (rb.manifest !== tryHash(pkg.manifest)) problems.push('manifest');
    if (rb.packageId !== mb.packageId) problems.push('package id');
    if (rb.merkleRoot !== mb.merkleRoot) problems.push('Merkle root');
    if (rb.entryCount !== mb.entries.length) problems.push('entry count');
    if (rb.revocationList !== revocationListHash) problems.push('revocation list');
    add('receipt.binding', problems.length ? 'fail' : 'pass', problems.length ? `receipt does not match the package: ${problems.join(', ')}` : 'receipt binds this manifest, Merkle root and revocation list');
  }

  // The signed Proof Spine records inside the package.
  const gateEnvelope = entries.get(PATHS.gate);
  const gate = checkSigned(gateEnvelope, 'ReleaseGateEvaluation', 'records', trust, revokedKeys);
  add('record.release_gate_evaluation.signature', gate.ok ? 'pass' : 'fail', gate.detail);
  const replay = checkSigned(entries.get(PATHS.replay), 'ReplayVerification', 'records', trust, revokedKeys);
  add('record.replay_verification.signature', replay.ok ? 'pass' : 'fail', replay.detail);
  const ledger = checkSigned(entries.get(PATHS.ledger), 'MatterLedgerRecord', 'records', trust, revokedKeys);
  add('record.matter_ledger_record.signature', ledger.ok ? 'pass' : 'fail', ledger.detail);
  const gb = gate.body;
  const pb = replay.body;
  const lb = ledger.body;
  const gateHash = tryHash(gateEnvelope);

  if (mb === null || gb === null || lb === null) add('records.same_subject', 'fail', 'a record is unreadable');
  else if (gb.matterId !== mb.matterId || lb.matterId !== mb.matterId || gb.actionId !== mb.actionId || lb.actionId !== mb.actionId) {
    add('records.same_subject', 'fail', 'the records describe different matters or actions');
  } else add('records.same_subject', 'pass', `matter ${mb.matterId}, action ${mb.actionId}`);

  // Replay: resolve the recorded inputs by hash and re-run the decision function.
  let resolved = null;
  if (gb === null) add('gate.inputs_resolve', 'fail', 'gate evaluation unreadable');
  else {
    const ins = gb.inputs;
    const candidate = {
      now: ins.now,
      registeredPolicyHash: ins.registeredPolicyHash,
      policy: resolve(ins.policy, 'Policy'),
      matter: ins.matter,
      action: resolve(ins.action, 'ProtectedAction'),
      approvals: ins.approvals.map((ref) => resolve(ref, 'Approval')),
      consents: ins.consents.map((ref) => resolve(ref, 'Consent')),
      redactionReviews: ins.redactionReviews.map((ref) => resolve(ref, 'RedactionReview')),
      revocations: ins.revocations.map((ref) => resolve(ref, 'Revocation')),
      executionCount: ins.executionCount,
    };
    const records = [candidate.policy, candidate.action, ...candidate.approvals, ...candidate.consents, ...candidate.redactionReviews, ...candidate.revocations];
    const missing = records.filter((r) => r === null).length;
    if (missing > 0) add('gate.inputs_resolve', 'fail', `${missing} of ${records.length} referenced records are not in the package`);
    else {
      resolved = candidate;
      add('gate.inputs_resolve', 'pass', `${records.length} supporting records resolved by hash`);
    }
  }

  if (resolved === null) add('gate.replay', 'fail', 'cannot replay: the recorded inputs did not resolve');
  else {
    const again = evaluateGate(resolved);
    const same = canonicalize({ decision: again.decision, checks: again.checks }) === canonicalize({ decision: gb.decision, checks: gb.checks });
    add('gate.replay', same ? 'pass' : 'fail', same ? `${DECISION_FUNCTION} reproduces ${gb.decision} on the recorded inputs` : `${DECISION_FUNCTION} gives ${again.decision} on the recorded inputs, not the recorded result`);
  }

  if (gb === null) add('gate.permit', 'fail', 'gate evaluation unreadable');
  else if (gb.decision === 'PERMIT') add('gate.permit', 'pass', 'the release gate permitted this action');
  else add('gate.permit', 'fail', `the release gate denied this action (${gb.checks.filter((c) => !c.pass).map((c) => c.id).join(', ')})`);

  if (pb === null || gb === null) add('replay.binding', 'fail', 'replay verification or gate evaluation unreadable');
  else if (pb.evaluation !== gateHash) add('replay.binding', 'fail', 'the replay verification is about a different gate evaluation');
  else if (pb.reproduced !== true || pb.decision !== gb.decision) add('replay.binding', 'fail', 'the replay verification does not confirm the recorded decision');
  else add('replay.binding', 'pass', 'the server-side replay confirmed the recorded decision');

  // The matter ledger: walk the hash chain back from the signed head.
  let events = null;
  if (lb === null) add('ledger.chain', 'fail', 'matter ledger record unreadable');
  else if (lb.eventCount > entries.size) add('ledger.chain', 'fail', 'the event count exceeds the package');
  else {
    const backwards = [];
    let hash = lb.head;
    let broken = null;
    for (let i = 0; i < lb.eventCount; i++) {
      const entry = byHash.get(hash);
      if (entry === undefined || !conformsTo(entry.value, 'MatterEvent')) {
        broken = `event ${lb.eventCount - i} is missing or malformed`;
        break;
      }
      backwards.push(entry.value);
      hash = entry.value.prevHash;
    }
    if (broken === null && hash !== GENESIS) broken = 'the chain does not begin at genesis';
    if (broken === null) {
      const forwards = backwards.reverse();
      for (let i = 0; i < forwards.length && broken === null; i++) {
        const e = forwards[i];
        if (e.seq !== i + 1) broken = `event ${i + 1} carries sequence number ${e.seq}`;
        else if (e.matterId !== lb.matterId || e.actionId !== lb.actionId) broken = `event ${i + 1} belongs to another matter or action`;
        else if (i > 0 && e.at < forwards[i - 1].at) broken = `event ${i + 1} is earlier than the event before it`;
      }
      if (broken === null) events = forwards;
    }
    add('ledger.chain', broken === null ? 'pass' : 'fail', broken ?? `${lb.eventCount} events hash-chained from genesis to the signed head`);
  }

  if (events === null) add('ledger.transitions', 'fail', 'the ledger chain did not verify');
  else if (gb === null) add('ledger.transitions', 'fail', 'gate evaluation unreadable');
  else {
    const problems = [];
    if (events[0].from !== null || events[0].to !== 'draft') problems.push('the first event does not create a draft');
    for (let i = 1; i < events.length; i++) {
      const { from, to } = events[i];
      if (from !== events[i - 1].to) problems.push(`event ${i + 1} starts from ${from}, not ${events[i - 1].to}`);
      else if (!TRANSITIONS.get(from).includes(to)) problems.push(`event ${i + 1}: ${from} → ${to} is not an edge of the state machine`);
    }
    const last = events[events.length - 1];
    if (last.to !== lb.state) problems.push('the signed ledger state is not the state of the last event');
    if (last.to !== 'released' && last.to !== 'verified') problems.push(`the action ended ${last.to}, not released`);
    if (events.filter((e) => e.to === 'executing').length !== 1) problems.push('the action did not execute exactly once');
    const authorized = events.find((e) => e.to === 'authorized');
    if (authorized === undefined || gateHash === null || !authorized.refs.includes(gateHash)) problems.push('the authorization does not rest on this gate evaluation');
    const submitted = events.find((e) => e.to === 'evidence_pending');
    if (submitted === undefined || !submitted.refs.includes(gb.inputs.action)) problems.push('the evaluated action is not the version that was submitted');
    add('ledger.transitions', problems.length ? 'fail' : 'pass', problems.length ? summarize(problems) : events.map((e) => e.to).join(' → '));
  }

  // Documents: disclosed ones must match their salted commitments; withheld ones are a gap.
  const action = resolved === null ? null : resolved.action;
  if (action === null || !conformsTo(action, 'ProtectedAction')) add('documents.commitments', 'fail', 'the authorized action is unreadable');
  else {
    const committed = new Set(action.documents.map((d) => d.commitment));
    const problems = [];
    for (const path of sortedPaths(entries.keys())) {
      const value = entries.get(path);
      if (isObject(value) && value.type === 'Document' && !committed.has(tryHash(value))) problems.push(`${path} is not a document of the authorized action`);
    }
    let withheld = 0;
    for (const doc of action.documents) {
      const entry = byHash.get(doc.commitment);
      if (entry === undefined) withheld += 1;
      else if (!conformsTo(entry.value, 'Document') || entry.value.name !== doc.name) problems.push(`${entry.path} does not match the commitment for ${doc.name}`);
    }
    if (problems.length) add('documents.commitments', 'fail', summarize(problems));
    else if (withheld) add('documents.commitments', 'gap', `${withheld} of ${action.documents.length} documents withheld; only their salted commitments are present`);
    else add('documents.commitments', 'pass', `${action.documents.length} documents disclosed and match their commitments`);
  }

  // Nothing in the package may have been revoked, except what the gate already took into account.
  const accounted = new Set((resolved === null ? [] : resolved.revocations).filter((r) => conformsTo(r, 'Revocation')).map((r) => r.targetHash));
  const present = [...byHash.keys(), tryHash(pkg.manifest), tryHash(pkg.receipt)].filter((h) => h !== null);
  const hits = present.filter((h) => revokedRecords.has(h) && !accounted.has(h));
  add('revocation.records', hits.length ? 'fail' : 'pass', hits.length ? `${hits.length} record(s) in this package have been revoked` : 'nothing in this package has been revoked since the decision');

  const subject = mb === null ? null : { packageId: mb.packageId, matterId: mb.matterId, actionId: mb.actionId, manifestHash: tryHash(pkg.manifest) };
  return finish('package', checks, subject, failClosed);
}

// ── Inclusion proof verification ────────────────────────────────────────────

export function verifyInclusionProof(bytes, trust, { revocations = null, failClosed = false } = {}) {
  const checks = [];
  const add = (id, status, detail) => checks.push({ id, status, detail });
  const parsed = parseJson(bytes);
  if (!parsed.ok || !conformsTo(parsed.value, 'InclusionProof')) {
    add('proof.parse', 'fail', parsed.ok ? 'not a proofspine-inclusion/1 proof' : parsed.why);
    return finish('inclusion', checks, null, failClosed);
  }
  const proof = parsed.value;
  add('proof.parse', 'pass', `inclusion proof for ${proof.path}`);
  const current = checkCurrentRevocations(revocations, trust, null);
  add('revocation_list.current', current.status, current.detail);
  const revokedKeys = new Set(current.list === null ? [] : current.list.revokedKeys.map((k) => k.keyId));
  const revokedRecords = new Set(current.list === null ? [] : current.list.revokedRecords.map((r) => r.hash));

  const receipt = checkSigned(proof.receipt, 'ExportReceipt', 'records', trust, revokedKeys);
  add('receipt.signature', receipt.ok ? 'pass' : 'fail', receipt.detail);
  const rb = receipt.body;
  const recordHash = tryHash(proof.record);
  if (rb === null) add('proof.inclusion', 'fail', 'receipt unreadable');
  else if (recordHash === null) add('proof.inclusion', 'fail', 'the record has no canonical form');
  else if (proof.auditPath.length > 64) add('proof.inclusion', 'fail', 'the audit path is too long');
  else {
    const leaf = leafHashOf({ path: proof.path, hash: recordHash });
    const path = proof.auditPath.map((h) => Buffer.from(h.slice(7), 'hex'));
    const holds = inclusionHolds(leaf, proof.leafIndex, rb.entryCount, path, Buffer.from(rb.merkleRoot.slice(7), 'hex'));
    add('proof.inclusion', holds ? 'pass' : 'fail', holds ? `${proof.path} is entry ${proof.leafIndex + 1} of ${rb.entryCount} under the signed Merkle root` : 'the audit path does not lead to the signed Merkle root');
  }
  const revoked = recordHash !== null && revokedRecords.has(recordHash);
  add('revocation.records', revoked ? 'fail' : 'pass', revoked ? 'this record has been revoked' : 'the record has not been revoked');
  const subject = rb === null ? null : { packageId: rb.packageId, matterId: null, actionId: null, manifestHash: rb.manifest };
  return finish('inclusion', checks, subject, failClosed);
}

/** Verify an evidence package or an inclusion proof, whichever the file is. */
export function verifyFile(bytes, trust, options = {}) {
  const parsed = parseJson(bytes);
  const isProof = parsed.ok && isObject(parsed.value) && parsed.value.format === 'proofspine-inclusion/1';
  return isProof ? verifyInclusionProof(bytes, trust, options) : verifyPackage(bytes, trust, options);
}

// ── Command line ────────────────────────────────────────────────────────────

const RESULT = { pass: 'VERIFIED', gaps: 'VERIFIED WITH GAPS', fail: 'FAILED' };

export function formatReport(file, report) {
  const lines = [`${file}  (${report.kind}, ${VERIFIER})`];
  for (const c of report.checks) lines.push(`  ${c.status.toUpperCase().padEnd(4)}  ${c.id.padEnd(42)} ${c.detail}`);
  const count = (s) => report.checks.filter((c) => c.status === s).length;
  const gaps = count('gap');
  lines.push(`  result: ${RESULT[report.status]}  (${count('pass')} passed, ${gaps} ${gaps === 1 ? 'gap' : 'gaps'}, ${count('fail')} failed)`);
  return lines.join('\n');
}

function main(argv) {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        trust: { type: 'string' },
        revocations: { type: 'string' },
        'fail-closed': { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (error) {
    throw new UsageError(error.message);
  }
  const { values, positionals } = args;
  if (values.help || positionals.length === 0 || values.trust === undefined) {
    throw new UsageError('usage: proofspine-verify.mjs FILE... --trust TRUST.json [--revocations LIST.json] [--fail-closed] [--json]');
  }
  const read = (path) => {
    try {
      return readFileSync(path);
    } catch (error) {
      throw new UsageError(`cannot read ${path}: ${error.message}`);
    }
  };
  const trust = loadTrust(read(values.trust));
  const options = { revocations: values.revocations === undefined ? null : read(values.revocations), failClosed: values['fail-closed'] };
  const reports = positionals.map((file) => ({ file, ...verifyFile(read(file), trust, options) }));
  if (values.json) process.stdout.write(`${JSON.stringify(reports, null, 2)}\n`);
  else process.stdout.write(`${reports.map((r) => formatReport(r.file, r)).join('\n\n')}\n`);
  return reports.every((r) => r.status !== 'fail') ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
