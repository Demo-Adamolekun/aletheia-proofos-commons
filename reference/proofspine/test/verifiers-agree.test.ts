/**
 * "Two verifiers that must agree exactly": the JavaScript and Python
 * verifiers are run as command-line programs on the same files and must give
 * the same overall result and the same status for every check, in order —
 * on genuine evidence, on every tampering, on hundreds of random corruptions,
 * on malformed input, and on every decision path of the release gate.
 */
import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { after, test } from 'node:test';
import { canonicalize, hashOf, sha256Hex } from '../src/server/proofspine/canonical.ts';
import type { ProofSpine } from '../src/server/proofspine/proofspine.ts';
import { demoKeys, newSpine, PEOPLE, RELEASE_POLICY, runScenario } from '../src/scenario.ts';
import { TAMPERS } from '../src/tampers.ts';
import {
  failed,
  forcePackage,
  havePython,
  JS_VERIFIER,
  mutateStructure,
  mutateText,
  outcome,
  PY_VERIFIER,
  PYTHON,
  runCli,
  scratchDir,
  seededRandom,
  writeJson,
  type Report,
} from './helpers.ts';

const skip = havePython ? false : `${PYTHON} is not available`;
const s = await runScenario();
const dir = scratchDir();
after(() => rmSync(dir, { recursive: true, force: true }));
const trust = writeJson(dir, 'trust.json', s.trust);
const current = writeJson(dir, 'revocations.json', s.revocationList);
const evidenceFile = writeJson(dir, 'evidence.json', s.evidence);
const proof = s.spine.inclusionProof(s.evidence, 'supporting/approvals/apr-0002.json');

/** Run both verifiers on the files and require identical outcomes; returns the JavaScript reports. */
function agree(files: readonly string[], args: readonly string[]): Report[] {
  const js = runCli('js', files, args);
  const py = runCli('py', files, args);
  assert.equal(js.length, files.length);
  assert.equal(py.length, files.length);
  files.forEach((file, i) => assert.deepEqual(outcome(py[i]!), outcome(js[i]!), `the verifiers disagree on ${file}`));
  return js;
}

const statusOf = (report: Report, id: string) => report.checks.find((c) => c.id === id)?.status;

test('they agree on genuine evidence, a hashes-only export and inclusion proofs, open or fail-closed', { skip }, () => {
  const files = [
    evidenceFile,
    writeJson(dir, 'hashes-only.json', s.hashesOnly),
    writeJson(dir, 'inclusion.json', proof),
    writeJson(dir, 'inclusion-revoked.json', s.spine.inclusionProof(s.evidence, 'supporting/approvals/apr-0001.json')),
  ];
  const runs: [string[], string[]][] = [
    [['--trust', trust], ['gaps', 'gaps', 'gaps', 'gaps']],
    [['--trust', trust, '--revocations', current], ['pass', 'gaps', 'pass', 'fail']],
    [['--trust', trust, '--revocations', current, '--fail-closed'], ['pass', 'fail', 'pass', 'fail']],
  ];
  for (const [args, expected] of runs) assert.deepEqual(agree(files, args).map((r) => r.status), expected, args.join(' '));
});

test('they agree on every tampering in the lab', { skip }, () => {
  const files = TAMPERS.map((tamper, i) => writeJson(dir, `tamper-${i}.json`, tamper.apply(s.evidence)));
  const reports = agree(files, ['--trust', trust, '--revocations', current]);
  reports.forEach((report, i) => {
    for (const id of TAMPERS[i]!.mustFail) assert.ok(failed(report).includes(id), `${TAMPERS[i]!.name}: ${id}`);
  });
});

test('they agree on a revoked signing key, a stale revocation list and a list signed with the wrong key', { skip }, async () => {
  const later = await runScenario();
  later.spine.revokeKey('records', 'the records key was exposed');
  const lists = {
    'key-revoked': later.spine.currentRevocationList(),
    stale: newSpine(s.keys).currentRevocationList(),
    'wrong-key': { ...s.revocationList, signature: s.evidence.manifest.signature },
  };
  for (const [name, list] of Object.entries(lists)) {
    const [report] = agree([evidenceFile], ['--trust', trust, '--revocations', writeJson(dir, `list-${name}.json`, list)]);
    assert.equal(report!.status, 'fail', name);
  }
});

test('they agree on 230 random corruptions of a package and of an inclusion proof', { skip }, () => {
  const random = seededRandom(20261203);
  const files: string[] = [];
  for (let i = 0; i < 150; i++) files.push(writeJson(dir, `structural-${i}.json`, mutateStructure(s.evidence, random)));
  const text = JSON.stringify(s.evidence);
  for (let i = 0; i < 50; i++) files.push(writeJson(dir, `textual-${i}.json`, mutateText(text, random)));
  for (let i = 0; i < 30; i++) files.push(writeJson(dir, `proof-${i}.json`, mutateStructure(proof, random)));
  const reports = agree(files, ['--trust', trust, '--revocations', current]);
  // The corruptions must reach deep into the checks, not just fail to parse.
  const reached = new Set(reports.flatMap(failed));
  assert.ok(reached.size >= 18, `only ${reached.size} different checks failed: ${[...reached].join(', ')}`);
});

test('they agree on malformed and unusual input', { skip }, () => {
  const text = JSON.stringify(s.evidence);
  const once = (from: string, to: string) => {
    assert.ok(text.includes(from), from);
    return text.replace(from, to);
  };
  const nested = (depth: number) => '['.repeat(depth) + ']'.repeat(depth);
  const cases: [string, string | Buffer][] = [
    ['empty', ''],
    ['not-json', 'not json'],
    ['array', '[]'],
    ['null', 'null'],
    ['nested-deep', nested(100_000)],
    ['nested-33', nested(33)],
    ['bom', `﻿${text}`],
    ['invalid-utf8', Buffer.concat([Buffer.from(text.slice(0, 200)), Buffer.from([0xc3, 0x28]), Buffer.from(text.slice(200))])],
    ['whitespace', ` \n\t${text}\r\n `],
    ['trailing-garbage', `${text}x`],
    ['one-point-zero', once('"version":1', '"version":1.0')],
    ['exponent', once('"version":1', '"version":1e0')],
    ['negative-zero', once('"version":1', '"version":-0')],
    ['huge-number', once('"version":1', '"version":1e400')],
    ['unsafe-integer', once('"version":1', '"version":9007199254740993')],
    ['long-integer', once('"version":1', `"version":${'1'.repeat(30)}`)],
    ['nan', once('"version":1', '"version":NaN')],
    ['lone-surrogate', once('"actionId":"act-0001"', '"actionId":"act-\\ud800"')],
    ['escaped-characters', once('"actionId":"act-0001"', '"actionId":"act-\\u0030\\u0030\\u0030\\u0031"')],
    ['duplicate-key', once('{"format":"proofspine-evidence/1"', '{"format":"other","format":"proofspine-evidence/1"')],
    ['duplicate-key-escaped', once('{"format":"proofspine-evidence/1"', '{"\\u0066ormat":"other","format":"proofspine-evidence/1"')],
    ['duplicate-key-in-letter', once('"content":"Notice of decision', '"content":"Benefits denied.","content":"Notice of decision')],
    ['proto-key', once('{"format":"proofspine-evidence/1"', '{"__proto__":{"x":1},"format":"proofspine-evidence/1"')],
  ];
  const files = cases.map(([name, content]) => writeJson(dir, `case-${name}.json`, content));
  const reports = agree(files, ['--trust', trust, '--revocations', current]);
  const byName = Object.fromEntries(cases.map(([name], i) => [name, reports[i]!.status]));
  // Spelling a number differently does not change the record; a different value does.
  assert.equal(byName['whitespace'], 'pass');
  assert.equal(byName['one-point-zero'], 'pass');
  assert.equal(byName['exponent'], 'pass');
  assert.equal(byName['escaped-characters'], 'pass');
  for (const name of ['empty', 'not-json', 'nested-deep', 'nested-33', 'bom', 'invalid-utf8', 'trailing-garbage', 'huge-number', 'nan', 'lone-surrogate', 'proto-key']) {
    assert.equal(byName[name], 'fail', name);
  }
  // A document that could be read two ways is refused before anything else is checked.
  for (const name of ['duplicate-key', 'duplicate-key-escaped', 'duplicate-key-in-letter']) {
    const report = reports[cases.findIndex(([n]) => n === name)]!;
    assert.deepEqual(failed(report), ['package.parse'], name);
    assert.equal(report.checks[0]!.detail, 'an object has the same key twice');
  }
});

test('they find the same duplicate keys, wherever they hide', { skip }, () => {
  const DUPLICATE = 'an object has the same key twice';
  const OTHER = 'not a proofspine-evidence/1 package';
  const cases: [string, string][] = [
    ['{"a":1,"a":2}', DUPLICATE],
    ['{"a":1,"\\u0061":2}', DUPLICATE],
    ['{"":1,"":2}', DUPLICATE],
    ['{"a" : 1 , "a" : 2}', DUPLICATE],
    ['{"x":[1,{"y":1,"y":2}]}', DUPLICATE],
    ['{"a":[],"b":{},"a":3}', DUPLICATE],
    ['{"\\ud83d\\ude00":1,"😀":2}', DUPLICATE],
    ['{"a\\\\":1,"a\\\\":2}', DUPLICATE],
    ['{"a":{"b":1},"c":{"b":2}}', OTHER],
    ['[{"a":1},{"a":2}]', OTHER],
    ['{"a":"}{\\"a\\":","b":1}', OTHER],
    ['{"a\\"":1,"a":2}', OTHER],
    ['{"a\\\\":1,"a":2}', OTHER],
    ['{"a":"a","b":"a"}', OTHER],
  ];
  const files = cases.map(([text], i) => writeJson(dir, `keys-${i}.json`, text));
  for (const which of ['js', 'py'] as const) {
    assert.deepEqual(runCli(which, files, ['--trust', trust]).map((r) => r.checks[0]!.detail), cases.map(([, detail]) => detail), which);
  }
});

/** How to set up an action so the gate makes one particular decision. */
interface Plan {
  readonly kind?: string;
  readonly consent?: 'missing' | 'expired' | 'withdrawn';
  readonly review?: 'missing' | 'changes_required';
  readonly approvers?: readonly string[];
  /** A change made just before the gate runs, as if straight in the database. */
  readonly before?: (spine: ProofSpine, actionId: string) => void;
}

const keys = demoKeys();
const MATTER = 'M-C-0001';

function evaluated(plan: Plan): { spine: ProofSpine; actionId: string } {
  const spine = newSpine(keys);
  spine.openMatter(MATTER, 'a conformance matter (fictional)');
  if (plan.consent !== 'missing') {
    const consent = spine.recordConsent({
      matterId: MATTER,
      subjectId: 'person:conformance',
      purpose: 'release_documents',
      grantedAt: '2026-10-01T00:00:00.000Z',
      expiresAt: plan.consent === 'expired' ? '2026-10-31T00:00:00.000Z' : '2027-10-01T00:00:00.000Z',
    });
    if (plan.consent === 'withdrawn') spine.revoke(hashOf(consent), 'consent withdrawn', 'person:conformance');
  }
  const { actionId } = spine.proposeAction(
    { matterId: MATTER, kind: plan.kind ?? 'release_documents', summary: 'Release the decision letter', recipient: 'the applicant (fictional)' },
    PEOPLE.caseworker,
    [{ name: 'letter.txt', content: 'Decision (fictional): approved.\n' }],
  );
  spine.submitForEvidence(actionId, PEOPLE.caseworker);
  if (plan.review !== 'missing') spine.recordRedactionReview(actionId, PEOPLE.privacyOfficer, plan.review ?? 'approved');
  spine.requestEvaluation(actionId, PEOPLE.caseworker);
  for (const approver of plan.approvers ?? [PEOPLE.reviewerB, PEOPLE.reviewerC]) spine.approve(actionId, approver);
  plan.before?.(spine, actionId);
  spine.evaluate(actionId);
  return { spine, actionId };
}

const edit = (spine: ProofSpine, actionId: string, change: object) => spine.store.actions.set(actionId, { ...spine.store.actions.get(actionId)!, ...change });

const DECISIONS: [string, Plan, string[]][] = [
  ['permit', {}, []],
  ['policy-edited', { before: (spine) => void (spine.store.policy = { ...RELEASE_POLICY, rules: [{ ...RELEASE_POLICY.rules[0]!, minApprovals: 1 }] }) }, ['policy_active_and_intact:policy_hash_mismatch']],
  ['policy-retired', {
    before: (spine) => {
      spine.store.policy = { ...RELEASE_POLICY, status: 'retired' };
      spine.store.registeredPolicyHash = hashOf(spine.store.policy);
    },
  }, ['policy_active_and_intact:policy_not_active']],
  ['no-rule', { kind: 'publish_report' }, [
    'rule_permits_action_kind:no_rule_for_action_kind',
    'distinct_approvals_sufficient:no_rule_for_action_kind',
    'consent_in_order:no_rule_for_action_kind',
    'redaction_review_in_order:no_rule_for_action_kind',
  ]],
  ['matter-closed', { before: (spine) => spine.closeMatter(MATTER) }, ['matter_open:matter_not_open']],
  ['edited-after-approval', { before: (spine, id) => edit(spine, id, { recipient: 'someone else' }) }, [
    'action_unchanged_since_approval:approved_version_differs',
    'distinct_approvals_sufficient:insufficient_distinct_approvals',
    'redaction_review_in_order:redaction_review_stale',
  ]],
  ['already-run', { before: (spine, id) => void spine.store.executionCounts.set(id, 1) }, ['action_not_already_run:already_executed']],
  ['one-approval', { approvers: [PEOPLE.reviewerB] }, ['distinct_approvals_sufficient:insufficient_distinct_approvals']],
  ['approval-withdrawn', { before: (spine) => void spine.revoke(hashOf(spine.store.approvals[0]), 'withdrawn', PEOPLE.reviewerB) }, [
    'distinct_approvals_sufficient:insufficient_distinct_approvals',
  ]],
  ['self-approved', { approvers: [PEOPLE.caseworker, PEOPLE.reviewerB, PEOPLE.reviewerC] }, ['proposer_not_approver:proposer_approved_own_action']],
  ['no-consent', { consent: 'missing' }, ['consent_in_order:consent_missing']],
  ['consent-withdrawn', { consent: 'withdrawn' }, ['consent_in_order:consent_revoked']],
  ['consent-expired', { consent: 'expired' }, ['consent_in_order:consent_not_current']],
  ['no-review', { review: 'missing' }, ['redaction_review_in_order:redaction_review_missing']],
  ['review-wants-changes', { review: 'changes_required' }, ['redaction_review_in_order:redaction_review_not_approved']],
  ['malformed-action', { before: (spine, id) => edit(spine, id, { summary: 42 }) }, ['inputs_well_formed:malformed_inputs']],
];

test('they reproduce the server’s release-gate decision on every decision path', { skip }, () => {
  const files = DECISIONS.map(([name, plan, expected]) => {
    const { spine, actionId } = evaluated(plan);
    const body = spine.store.evaluations.get(actionId)!.body;
    assert.deepEqual(body.checks.filter((c) => !c.pass).map((c) => `${c.id}:${c.reason}`), expected, name);
    return writeJson(dir, `gate-${name}.json`, forcePackage(spine, keys, actionId));
  });
  const reports = agree(files, ['--trust', trust, '--revocations', current]);
  reports.forEach((report, i) => {
    const [name, , expected] = DECISIONS[i]!;
    assert.equal(statusOf(report, 'gate.replay'), 'pass', `${name}: ${report.checks.find((c) => c.id === 'gate.replay')?.detail}`);
    assert.equal(statusOf(report, 'gate.permit'), expected.length === 0 ? 'pass' : 'fail', name);
  });
});

/** Ask the Python verifier's own functions directly. */
function python(op: 'ed25519' | 'canonical' | 'usable-key', items: unknown[]): unknown[] {
  const driver = [
    'import base64, json, sys',
    'sys.path.insert(0, sys.argv[1])',
    'import proofspine_verify as v',
    'request = json.load(sys.stdin)',
    'def canonical(item):',
    '    ok, value, _ = v.parse_json(base64.b64decode(item))',
    '    try:',
    '        return v.canonicalize(value) if ok else None',
    '    except v.CanonicalError:',
    '        return None',
    'ops = {',
    "    'ed25519': lambda i: v.ed25519_verify(bytes.fromhex(i[0]), bytes.fromhex(i[1]), bytes.fromhex(i[2])),",
    "    'usable-key': lambda i: v.is_usable_public_key(bytes.fromhex(i)),",
    "    'canonical': canonical,",
    '}',
    "json.dump([ops[request['op']](item) for item in request['items']], sys.stdout)",
  ].join('\n');
  const run = spawnSync(PYTHON, ['-I', '-c', driver, dirname(PY_VERIFIER)], { input: JSON.stringify({ op, items }), encoding: 'utf8' });
  if (run.status !== 0) throw new Error(run.stderr);
  return JSON.parse(run.stdout) as unknown[];
}

const rawPublicKey = (key: KeyObject) => Buffer.from(key.export({ format: 'jwk' }).x!, 'base64url');
const nodeVerify = (publicKey: string, message: string, signature: string) => {
  try {
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(publicKey, 'hex').toString('base64url') }, format: 'jwk' });
    return verify(null, Buffer.from(message, 'hex'), key, Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
};

// RFC 8032, section 7.1, tests 1 to 3: [secret key, public key, message, signature].
const RFC8032 = [
  ['9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a', '',
    'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b'],
  ['4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb', '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c', '72',
    '92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00'],
  ['c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7', 'fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025', 'af82',
    '6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a'],
] as const;

test('the pure-Python Ed25519 agrees with Node’s on valid, altered and malleated signatures', { skip }, () => {
  const L = (1n << 252n) + 27742317777372353535851937790883648493n;
  const littleEndian = (n: bigint) => Buffer.from(n.toString(16).padStart(64, '0'), 'hex').reverse();
  const flip = (hex: string, i: number) => Buffer.from(Buffer.from(hex, 'hex').map((b, j) => (j === i ? b ^ 1 : b))).toString('hex');
  const items: [string, string, string][] = [];
  for (const [secret, publicKey, message, signature] of RFC8032) {
    const privateKey = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(secret, 'hex')]), format: 'der', type: 'pkcs8' });
    assert.equal(rawPublicKey(createPublicKey(privateKey)).toString('hex'), publicKey);
    assert.equal(sign(null, Buffer.from(message, 'hex'), privateKey).toString('hex'), signature);
    items.push([publicKey, message, signature]);
  }
  const random = seededRandom(8032);
  for (let i = 0; i < 12; i++) {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const message = Buffer.from(Array.from({ length: Math.floor(random() * 200) }, () => Math.floor(random() * 256))).toString('hex');
    const signature = sign(null, Buffer.from(message, 'hex'), privateKey).toString('hex');
    const pk = rawPublicKey(publicKey).toString('hex');
    const s = BigInt(`0x${Buffer.from(signature.slice(64), 'hex').reverse().toString('hex')}`);
    items.push(
      [pk, message, signature],
      [pk, message, flip(signature, Math.floor(random() * 32))], // R altered
      [pk, message, flip(signature, 32 + Math.floor(random() * 31))], // S altered
      [pk, `${message}00`, signature], // message altered
      [pk, message, signature.slice(0, 64) + littleEndian(s + L).toString('hex')], // S + L: the same point, a malleated encoding
      [items[0]![0], message, signature], // another key
    );
  }
  const node = items.map(([pk, message, signature]) => nodeVerify(pk, message, signature));
  assert.deepEqual(python('ed25519', items), node);
  assert.deepEqual(node.filter(Boolean).length, RFC8032.length + 12);
});

test('both refuse trust in small-order and non-canonical public keys', { skip }, () => {
  const P = (1n << 255n) - 19n;
  const littleEndian = (n: bigint) => Buffer.from(n.toString(16).padStart(64, '0'), 'hex').reverse().toString('hex');
  const identity = littleEndian(1n);
  const unusable: [string, string][] = [
    ['the identity point', identity],
    ['the identity point, encoded with y = p + 1', littleEndian(P + 1n)],
    ['the identity point, with the sign bit set', littleEndian(1n | (1n << 255n))],
    ['a point of order 8', 'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a'],
    ['not a point on the curve (y = 2)', littleEndian(2n)],
  ];
  // The danger is real: Node accepts a forgery under the identity key for any message.
  const basePoint = '5866666666666666666666666666666666666666666666666666666666666666';
  const forgery = basePoint + littleEndian(1n);
  assert.equal(nodeVerify(littleEndian(P + 1n), '6f6e65', forgery), true);

  assert.deepEqual(python('usable-key', unusable.map(([, key]) => key)), unusable.map(() => false));
  assert.deepEqual(python('usable-key', s.trust.keys.map((k) => k.publicKey)), [true, true]);
  for (const [name, publicKey] of unusable) {
    const keyId = `ed25519:${sha256Hex(Buffer.from(publicKey, 'hex')).slice(0, 16)}`;
    const file = writeJson(dir, `trust-${name.replace(/\W+/g, '-')}.json`, {
      format: 'proofspine-trust/1',
      keys: [...s.trust.keys, { keyId, publicKey, purposes: ['records'] }],
    });
    for (const [command, script] of [[process.execPath, JS_VERIFIER], [PYTHON, PY_VERIFIER]] as const) {
      const run = spawnSync(command, [script, evidenceFile, '--trust', file], { encoding: 'utf8' });
      assert.equal(run.status, 2, `${script} accepted ${name}`);
      assert.match(run.stderr, /not a usable Ed25519 public key/);
    }
  }
});

test('the server and the Python verifier give tricky values the same canonical form', { skip }, () => {
  const nested = (depth: number) => `${'['.repeat(depth)}1${']'.repeat(depth)}`;
  const expected: [string, string | null][] = [
    ['{"\\ue000":1,"\\ud83d\\ude00":2}', '{"😀":2,"":1}'], // UTF-16 order, not code point order
    ['{"b":1,"a":2,"A":3,"aa":4,"":5,"é":6,"z":7}', '{"":5,"A":3,"a":2,"aa":4,"b":1,"z":7,"é":6}'],
    ['1.0', '1'],
    ['-0', '0'],
    ['-0.0', '0'],
    ['1e2', '100'],
    ['1E2', '100'],
    ['100e-2', '1'],
    ['1.5', null],
    ['9007199254740991', '9007199254740991'],
    ['9007199254740992', null],
    ['-9007199254740991', '-9007199254740991'],
    ['1e400', null],
    ['123456789012345678901234567890', null],
    ['"\\u0000\\u001f\\u007f\\u2028\\u2029\\"\\\\\\/\\b\\f\\n\\r\\t"', '"\\u0000\\u001f\u007f  \\"\\\\/\\b\\f\\n\\r\\t"'],
    ['"\\ud800"', null],
    ['"\\udc00x"', null],
    ['"\\ud83d\\ude00"', '"😀"'],
    ['{"__proto__":1}', '{"__proto__":1}'],
    ['[]', '[]'],
    ['{}', '{}'],
    ['null', 'null'],
    ['""', '""'],
    [' \t\n{"a" : [ 1 , true , false , null ] }\r\n', '{"a":[1,true,false,null]}'],
    [nested(32), nested(32)],
    [nested(33), null],
    ['NaN', null],
    ['Infinity', null],
    ['﻿{}', null],
    ['{"a":1}x', null],
    ['01', null],
    ['', null],
  ];
  const serverCanonical = (text: string): string | null => {
    try {
      return canonicalize(JSON.parse(text));
    } catch {
      return null;
    }
  };
  const fromPython = python('canonical', expected.map(([text]) => Buffer.from(text, 'utf8').toString('base64')));
  expected.forEach(([text, canonical], i) => {
    assert.equal(serverCanonical(text), canonical, `server: ${text.slice(0, 60)}`);
    assert.equal(fromPython[i], canonical, `python: ${text.slice(0, 60)}`);
  });
});
