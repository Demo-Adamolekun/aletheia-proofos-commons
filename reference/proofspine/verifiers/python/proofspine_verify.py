#!/usr/bin/env python3
"""ProofSpine offline verifier — Python, standard library only.

Checks a ProofSpine evidence package, or a single-record inclusion proof,
with nothing but this file, Python 3.8+ and the public keys you choose to
trust: no server, no database, no private key, no third-party packages
(Ed25519 is implemented below from RFC 8032). It is written separately from
the server and from the JavaScript verifier (verifiers/js/proofspine-verify.mjs);
the two must agree exactly on which checks pass and which fail.

    python3 proofspine_verify.py FILE [FILE ...] --trust TRUST.json
            [--revocations CURRENT-REVOCATION-LIST.json] [--fail-closed] [--json]

Exit status: 0 verified (gaps allowed unless --fail-closed), 1 a check
failed, 2 usage error.
"""
import argparse
import functools
import hashlib
import json
import math
import re
import sys

VERIFIER = 'proofspine-verify (Python) 1.0.0'

# ── Record formats: byte-identical to src/server/proofspine/schemas.json ────
# BEGIN SCHEMAS
SCHEMAS = json.loads(r'''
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
''')
# END SCHEMAS

PATH_GATE = 'records/release-gate-evaluation.json'
PATH_REPLAY = 'records/replay-verification.json'
PATH_LEDGER = 'records/matter-ledger-record.json'
GENESIS = 'sha256:' + '0' * 64
DECISION_FUNCTION = 'release-gate/1'
MAX_DEPTH = 32
MAX_SAFE = 2 ** 53 - 1
MISSING = object()

# The authorization state machine: every edge, and nothing else.
TRANSITIONS = {
    'draft': ['evidence_pending'],
    'evidence_pending': ['evaluation_pending'],
    'evaluation_pending': ['authorized', 'denied', 'revoked'],
    'authorized': ['executing', 'revoked'],
    'executing': ['executed', 'failed'],
    'executed': ['released'],
    'released': ['verified'],
    'verified': [],
    'denied': [],
    'failed': [],
    'revoked': [],
}


class UsageError(Exception):
    pass


class CanonicalError(ValueError):
    pass


# ── JSON, canonical form, hashing ───────────────────────────────────────────
# JSON is read the way JavaScript's JSON.parse reads it, so that both
# verifiers see the same values: every number is a double (1.0 is the integer
# 1; a 30-digit integer is not a safe integer), and NaN/Infinity are not JSON.

def _parse_float(text):
    value = float(text)
    if math.isfinite(value) and value == int(value):
        return int(value)
    return value


def _parse_int(text):
    return int(text) if len(text) <= 20 else float('inf')


def _reject_constant(name):
    raise ValueError('not JSON: ' + name)


class _DuplicateKey(ValueError):
    pass


def _unique_keys(pairs):
    """Readers disagree on which of two equal keys wins, so refuse the ambiguity."""
    value = dict(pairs)
    if len(value) != len(pairs):
        raise _DuplicateKey()
    return value


def parse_json(data):
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        return False, None, 'not valid UTF-8'
    try:
        value = json.loads(text, parse_float=_parse_float, parse_int=_parse_int, parse_constant=_reject_constant,
                           object_pairs_hook=_unique_keys)
    except _DuplicateKey:
        return False, None, 'an object has the same key twice'
    except (ValueError, RecursionError):
        return False, None, 'not valid JSON'
    if _too_deep(value, 0):
        return False, None, 'nested deeper than %d' % MAX_DEPTH
    return True, value, None


def _too_deep(value, level):
    if not isinstance(value, (list, dict)):
        return False
    if level >= MAX_DEPTH:
        return True
    children = value if isinstance(value, list) else value.values()
    return any(_too_deep(child, level + 1) for child in children)


_SURROGATE = re.compile('[\ud800-\udfff]')


def _utf16(text):
    """Sort key: UTF-16 code units, the order canonical JSON (and JavaScript) uses."""
    return text.encode('utf-16-be', 'surrogatepass')


def _quote(text):
    if _SURROGATE.search(text):
        raise CanonicalError('lone surrogate')
    return json.dumps(text, ensure_ascii=False)


def canonicalize(value, level=0):
    if value is None:
        return 'null'
    if value is True:
        return 'true'
    if value is False:
        return 'false'
    if type(value) is int:
        if abs(value) > MAX_SAFE:
            raise CanonicalError('not a safe integer')
        return str(value)
    if type(value) is str:
        return _quote(value)
    if type(value) is list:
        if level >= MAX_DEPTH:
            raise CanonicalError('nested too deeply')
        return '[' + ','.join(canonicalize(item, level + 1) for item in value) + ']'
    if type(value) is dict:
        if level >= MAX_DEPTH:
            raise CanonicalError('nested too deeply')
        keys = sorted(value, key=_utf16)
        return '{' + ','.join(_quote(k) + ':' + canonicalize(value[k], level + 1) for k in keys) + '}'
    raise CanonicalError('no canonical form for ' + type(value).__name__)


def hash_of(value):
    return 'sha256:' + hashlib.sha256(canonicalize(value).encode('utf-8')).hexdigest()


def try_hash(value):
    try:
        return hash_of(value)
    except CanonicalError:
        return None


def sorted_paths(paths):
    return sorted(paths, key=_utf16)


# ── Schemas ─────────────────────────────────────────────────────────────────

def _is_text(v):
    return isinstance(v, str) and not _SURROGATE.search(v)


def _matches(regex):
    compiled = re.compile(regex)
    return lambda v: isinstance(v, str) and compiled.fullmatch(v) is not None


PRIMITIVES = {
    'str': lambda v: _is_text(v) and len(v) > 0,
    'text': _is_text,
    'int': lambda v: type(v) is int and 0 <= v <= MAX_SAFE,
    'posint': lambda v: type(v) is int and 1 <= v <= MAX_SAFE,
    'bool': lambda v: type(v) is bool,
    'hash': _matches(r'sha256:[0-9a-f]{64}'),
    'hex64': _matches(r'[0-9a-f]{64}'),
    'hex128': _matches(r'[0-9a-f]{128}'),
    'time': _matches(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z'),
    'state': lambda v: isinstance(v, str) and v in TRANSITIONS,
    'obj': lambda v: isinstance(v, dict),
    'any': lambda v: True,
}


def conforms(value, spec):
    if isinstance(spec, str):
        return PRIMITIVES[spec](value)
    if 'ref' in spec:
        return conforms(value, SCHEMAS[spec['ref']])
    if 'const' in spec:
        constant = spec['const']
        return type(value) is type(constant) and value == constant
    if 'enum' in spec:
        return isinstance(value, str) and value in spec['enum']
    if 'nullable' in spec:
        return value is None or conforms(value, spec['nullable'])
    if 'list' in spec:
        return isinstance(value, list) and all(conforms(item, spec['list']) for item in value)
    fields = spec['object']
    return (isinstance(value, dict) and len(value) == len(fields)
            and all(field in value and conforms(value[field], fields[field]) for field in fields))


def conforms_to(value, schema):
    return conforms(value, SCHEMAS[schema])


def is_object(value):
    return isinstance(value, dict)


# ── Ed25519 verification (RFC 8032), pure Python ────────────────────────────
# Cofactorless, like OpenSSL: R' = [S]B - [k]A must encode to exactly R, and
# S must be below the group order.

_P = 2 ** 255 - 19
_L = 2 ** 252 + 27742317777372353535851937790883648493
_D = -121665 * pow(121666, _P - 2, _P) % _P
_SQRT_M1 = pow(2, (_P - 1) // 4, _P)
_IDENTITY = (0, 1, 1, 0)


def _point_add(p, q):
    """Extended twisted Edwards coordinates; complete for Ed25519 (also doubles)."""
    x1, y1, z1, t1 = p
    x2, y2, z2, t2 = q
    a = (y1 - x1) * (y2 - x2) % _P
    b = (y1 + x1) * (y2 + x2) % _P
    c = 2 * t1 * t2 * _D % _P
    d = 2 * z1 * z2 % _P
    e, f, g, h = b - a, d - c, d + c, b + a
    return (e * f % _P, g * h % _P, f * g % _P, e * h % _P)


def _scalar_mult(scalar, point):
    result = _IDENTITY
    while scalar > 0:
        if scalar & 1:
            result = _point_add(result, point)
        point = _point_add(point, point)
        scalar >>= 1
    return result


def _recover_x(y, sign):
    if y >= _P:
        return None
    x2 = (y * y - 1) * pow(_D * y * y + 1, _P - 2, _P) % _P
    if x2 == 0:
        return None if sign else 0
    x = pow(x2, (_P + 3) // 8, _P)
    if (x * x - x2) % _P != 0:
        x = x * _SQRT_M1 % _P
    if (x * x - x2) % _P != 0:
        return None
    if x & 1 != sign:
        x = _P - x
    return x


def _decode_point(data):
    y = int.from_bytes(data, 'little')
    sign = y >> 255
    y &= (1 << 255) - 1
    x = _recover_x(y, sign)
    if x is None:
        return None
    return (x, y, 1, x * y % _P)


def _encode_point(point):
    x, y, z, _ = point
    z_inv = pow(z, _P - 2, _P)
    x, y = x * z_inv % _P, y * z_inv % _P
    return (y | ((x & 1) << 255)).to_bytes(32, 'little')


_B_Y = 4 * pow(5, _P - 2, _P) % _P
_B = (_recover_x(_B_Y, 0), _B_Y, 1, _recover_x(_B_Y, 0) * _B_Y % _P)


@functools.lru_cache(maxsize=4096)
def ed25519_verify(public_key, message, signature):
    if len(public_key) != 32 or len(signature) != 64:
        return False
    a = _decode_point(public_key)
    if a is None:
        return False
    r_bytes, s = signature[:32], int.from_bytes(signature[32:], 'little')
    if s >= _L:
        return False
    k = int.from_bytes(hashlib.sha512(r_bytes + public_key + message).digest(), 'little') % _L
    minus_a = ((-a[0]) % _P, a[1], a[2], (-a[3]) % _P)
    return _encode_point(_point_add(_scalar_mult(s, _B), _scalar_mult(k, minus_a))) == r_bytes


# ── Keys and signatures ─────────────────────────────────────────────────────

def key_id_of(public_key_hex):
    return 'ed25519:' + hashlib.sha256(bytes.fromhex(public_key_hex)).hexdigest()[:16]


# A trusted key must be the canonical encoding of a curve point of large
# order. A small-order key such as the identity point verifies forged
# signatures, and OpenSSL accepts non-canonical encodings that this verifier
# does not, so both verifiers refuse such keys when loading trust.
_SMALL_ORDER = frozenset(bytes.fromhex(h) for h in (
    '0100000000000000000000000000000000000000000000000000000000000000',
    'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
    '0000000000000000000000000000000000000000000000000000000000000000',
    '0000000000000000000000000000000000000000000000000000000000000080',
    'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
    'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa',
    '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
    '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85',
))


def is_usable_public_key(public_key):
    return public_key not in _SMALL_ORDER and _decode_point(public_key) is not None


def load_trust(data):
    """The keys you choose to trust, by key id."""
    ok, value, _ = parse_json(data)
    if not ok or not conforms_to(value, 'TrustFile'):
        raise UsageError('the trust file is not a proofspine-trust/1 document')
    trust = {}
    for key in value['keys']:
        if key_id_of(key['publicKey']) != key['keyId']:
            raise UsageError('trust file: %s does not match its public key' % key['keyId'])
        if not is_usable_public_key(bytes.fromhex(key['publicKey'])):
            raise UsageError('trust file: %s is not a usable Ed25519 public key' % key['keyId'])
        trust[key['keyId']] = {'publicKey': key['publicKey'], 'purposes': set(key['purposes'])}
    return trust


def check_signed(envelope, type_name, purpose, trust, revoked_keys):
    """Check one signed record. The body is returned whenever it is well formed, even if the signature fails."""
    if envelope is MISSING:
        return False, None, 'missing'
    if not conforms_to(envelope, 'Envelope'):
        return False, None, 'not a signed record'
    body = envelope['body']
    if not conforms_to(body, type_name):
        return False, None, 'not a well-formed %s' % type_name
    key_id, value = envelope['signature']['keyId'], envelope['signature']['value']
    key = trust.get(key_id)
    if key is None:
        return False, body, 'signed by %s, which you do not trust' % key_id
    if purpose not in key['purposes']:
        return False, body, '%s is not trusted to sign %s' % (key_id, purpose)
    if key_id in revoked_keys:
        return False, body, 'signing key %s has been revoked' % key_id
    message = canonicalize(body).encode('utf-8')
    if not ed25519_verify(bytes.fromhex(key['publicKey']), message, bytes.fromhex(value)):
        return False, body, 'signature does not verify'
    return True, body, 'signed by %s' % key_id


def check_current_revocations(data, trust, bound_list):
    if data is None:
        return 'gap', None, 'no current revocation list supplied (--revocations); revocations after export are not checked'
    ok, value, why = parse_json(data)
    if not ok:
        return 'fail', None, 'supplied revocation list: ' + why
    ok, body, detail = check_signed(value, 'RevocationList', 'revocations', trust, set())
    if not ok:
        return 'fail', None, 'supplied revocation list: ' + detail
    if bound_list is not None and body['sequence'] < bound_list['sequence']:
        return 'fail', None, "supplied revocation list (sequence %d) is older than the package's (%d)" % (
            body['sequence'], bound_list['sequence'])
    return 'pass', body, 'checked against revocation list sequence %d' % body['sequence']


# ── Merkle tree (RFC 6962 hashing, RFC 9162 inclusion proofs) ───────────────

def _sha256(*parts):
    digest = hashlib.sha256()
    for part in parts:
        digest.update(part)
    return digest.digest()


def leaf_hash_of(entry):
    return _sha256(b'\x00', canonicalize({'hash': entry['hash'], 'path': entry['path']}).encode('utf-8'))


def tree_hash(leaves):
    if not leaves:
        return _sha256()
    if len(leaves) == 1:
        return leaves[0]
    k = 1
    while k * 2 < len(leaves):
        k *= 2
    return _sha256(b'\x01', tree_hash(leaves[:k]), tree_hash(leaves[k:]))


def inclusion_holds(leaf, index, size, path, root):
    if index >= size:
        return False
    fn, sn, r = index, size - 1, leaf
    for p in path:
        if sn == 0:
            return False
        if fn % 2 == 1 or fn == sn:
            r = _sha256(b'\x01', p, r)
            while fn % 2 == 0 and fn != 0:
                fn //= 2
                sn //= 2
        else:
            r = _sha256(b'\x01', r, p)
        fn //= 2
        sn //= 2
    return sn == 0 and r == root


# ── The release gate, release-gate/1 (this verifier's own copy, for replay) ─

GATE_CHECKS = (
    'policy_active_and_intact',
    'rule_permits_action_kind',
    'matter_open',
    'action_unchanged_since_approval',
    'action_not_already_run',
    'distinct_approvals_sufficient',
    'proposer_not_approver',
    'consent_in_order',
    'redaction_review_in_order',
)
OK = (True, 'ok')
NOT_REQUIRED = (True, 'not_required')


def _fail(reason):
    return (False, reason)


def _policy_active_and_intact(c):
    inp = c['input']
    if hash_of(inp['policy']) != inp['registeredPolicyHash']:
        return _fail('policy_hash_mismatch')
    if inp['policy']['status'] != 'active':
        return _fail('policy_not_active')
    return OK


def _rule_permits_action_kind(c):
    return _fail('no_rule_for_action_kind') if c['rule'] is None else OK


def _matter_open(c):
    inp = c['input']
    if inp['matter']['matterId'] != inp['action']['matterId']:
        return _fail('matter_mismatch')
    if inp['matter']['status'] != 'open':
        return _fail('matter_not_open')
    return OK


def _action_unchanged_since_approval(c):
    if any(a['actionHash'] != c['action_hash'] for a in c['approvals']):
        return _fail('approved_version_differs')
    return OK


def _action_not_already_run(c):
    return _fail('already_executed') if c['input']['executionCount'] != 0 else OK


def _distinct_approvals_sufficient(c):
    rule = c['rule']
    if rule is None:
        return _fail('no_rule_for_action_kind')
    proposer = c['input']['action']['proposerId']
    approvers = {a['approverId'] for a in c['approvals']
                 if a['actionHash'] == c['action_hash'] and a['approverId'] != proposer}
    return OK if len(approvers) >= rule['minApprovals'] else _fail('insufficient_distinct_approvals')


def _proposer_not_approver(c):
    proposer = c['input']['action']['proposerId']
    if any(a['approverId'] == proposer for a in c['approvals']):
        return _fail('proposer_approved_own_action')
    return OK


def _consent_in_order(c):
    rule, inp = c['rule'], c['input']
    if rule is None:
        return _fail('no_rule_for_action_kind')
    if not rule['requireConsent']:
        return NOT_REQUIRED
    action, now = inp['action'], inp['now']
    candidates = [x for x in inp['consents'] if x['matterId'] == action['matterId'] and x['purpose'] == action['kind']]
    if not candidates:
        return _fail('consent_missing')
    live = [x for x in candidates if c['is_live'](x)]
    if not live:
        return _fail('consent_revoked')
    if any(x['grantedAt'] <= now < x['expiresAt'] for x in live):
        return OK
    return _fail('consent_not_current')


def _redaction_review_in_order(c):
    rule, inp = c['rule'], c['input']
    if rule is None:
        return _fail('no_rule_for_action_kind')
    if not rule['requireRedactionReview']:
        return NOT_REQUIRED
    reviews = [r for r in inp['redactionReviews'] if r['actionId'] == inp['action']['actionId'] and c['is_live'](r)]
    if not reviews:
        return _fail('redaction_review_missing')
    current = [r for r in reviews if r['actionHash'] == c['action_hash']]
    if not current:
        return _fail('redaction_review_stale')
    if all(r['outcome'] == 'approved' for r in current):
        return OK
    return _fail('redaction_review_not_approved')


GATE = {
    'policy_active_and_intact': _policy_active_and_intact,
    'rule_permits_action_kind': _rule_permits_action_kind,
    'matter_open': _matter_open,
    'action_unchanged_since_approval': _action_unchanged_since_approval,
    'action_not_already_run': _action_not_already_run,
    'distinct_approvals_sufficient': _distinct_approvals_sufficient,
    'proposer_not_approver': _proposer_not_approver,
    'consent_in_order': _consent_in_order,
    'redaction_review_in_order': _redaction_review_in_order,
}


def _attempt(check):
    try:
        return check()
    except Exception:  # fail closed: an internal error is a failed check
        return _fail('internal_error')


def evaluate_gate(inp):
    checks = []

    def record(check_id, outcome):
        checks.append({'id': check_id, 'pass': outcome[0], 'reason': outcome[1]})

    record('inputs_well_formed', _attempt(lambda: OK if conforms_to(inp, 'GateInput') else _fail('malformed_inputs')))
    if not checks[0]['pass']:
        return {'decision': 'DENY', 'checks': checks}
    try:
        revoked = {r['targetHash'] for r in inp['revocations']}

        def is_live(record_value):
            return hash_of(record_value) not in revoked

        action = inp['action']
        context = {
            'input': inp,
            'action_hash': hash_of(action),
            'rule': next((r for r in inp['policy']['rules'] if r['actionKind'] == action['kind']), None),
            'approvals': [a for a in inp['approvals'] if a['actionId'] == action['actionId'] and is_live(a)],
            'is_live': is_live,
        }
    except Exception:
        record('internal_error', _fail('internal_error'))
        return {'decision': 'DENY', 'checks': checks}
    for check_id in GATE_CHECKS:
        record(check_id, _attempt(lambda: GATE[check_id](context)))
    return {'decision': 'PERMIT' if all(c['pass'] for c in checks) else 'DENY', 'checks': checks}


# ── Package verification ────────────────────────────────────────────────────

def _summarize(problems):
    if len(problems) <= 2:
        return '; '.join(problems)
    return '%s (and %d more)' % ('; '.join(problems[:2]), len(problems) - 2)


def _finish(kind, checks, subject, fail_closed):
    if fail_closed:
        checks = [dict(c, status='fail', detail='fail-closed: ' + c['detail']) if c['status'] == 'gap' else c
                  for c in checks]
    statuses = [c['status'] for c in checks]
    status = 'fail' if 'fail' in statuses else 'gaps' if 'gap' in statuses else 'pass'
    return {'verifier': VERIFIER, 'kind': kind, 'status': status, 'failClosed': fail_closed,
            'subject': subject, 'checks': checks}


def verify_package(data, trust, revocations=None, fail_closed=False):
    checks = []

    def add(check_id, status, detail):
        checks.append({'id': check_id, 'status': status, 'detail': detail})

    ok, pkg, why = parse_json(data)
    if not ok or not conforms_to(pkg, 'Package'):
        add('package.parse', 'fail', 'not a proofspine-evidence/1 package' if ok else why)
        return _finish('package', checks, None, fail_closed)
    entries = pkg['entries']
    add('package.parse', 'pass', '%d entries' % len(entries))

    # Content index: every entry by its hash (the first path in canonical order wins).
    by_hash = {}
    for path in sorted_paths(entries):
        digest = try_hash(entries[path])
        if digest is not None and digest not in by_hash:
            by_hash[digest] = (path, entries[path])

    def resolve(ref, type_name):
        found = by_hash.get(ref)
        if found is not None and is_object(found[1]) and found[1].get('type') == type_name:
            return found[1]
        return None

    # The revocation list bound into the package, and the current one you supply.
    bound_ok, bound_body, detail = check_signed(pkg['revocationList'], 'RevocationList', 'revocations', trust, set())
    add('revocation_list.signature', 'pass' if bound_ok else 'fail', detail)
    status, current_list, detail = check_current_revocations(revocations, trust, bound_body if bound_ok else None)
    add('revocation_list.current', status, detail)
    revoked_keys, revoked_records = set(), set()
    for revocation_list in (bound_body if bound_ok else None, current_list):
        if revocation_list is None:
            continue
        revoked_keys.update(k['keyId'] for k in revocation_list['revokedKeys'])
        revoked_records.update(r['hash'] for r in revocation_list['revokedRecords'])

    # The manifest: every entry, the Merkle root, the revocation-list binding.
    manifest_ok, mb, detail = check_signed(pkg['manifest'], 'VerificationManifest', 'records', trust, revoked_keys)
    add('manifest.signature', 'pass' if manifest_ok else 'fail', detail)
    revocation_list_hash = try_hash(pkg['revocationList'])

    if mb is None:
        add('manifest.revocation_binding', 'fail', 'manifest unreadable')
    elif mb['revocationList']['hash'] != revocation_list_hash:
        add('manifest.revocation_binding', 'fail', 'the revocation list is not the one bound into the manifest')
    elif bound_body is None or mb['revocationList']['sequence'] != bound_body['sequence']:
        add('manifest.revocation_binding', 'fail', 'revocation list sequence differs from the manifest')
    else:
        add('manifest.revocation_binding', 'pass', 'bound to revocation list sequence %d' % mb['revocationList']['sequence'])

    if mb is None:
        add('manifest.entries', 'fail', 'manifest unreadable')
    else:
        problems = []
        listed = [e['path'] for e in mb['entries']]
        for i in range(1, len(listed)):
            if not _utf16(listed[i - 1]) < _utf16(listed[i]):
                problems.append('entries are not in canonical order')
                break
        for entry in mb['entries']:
            if entry['path'] not in entries:
                problems.append('missing ' + entry['path'])
            elif try_hash(entries[entry['path']]) != entry['hash']:
                problems.append('changed ' + entry['path'])
        listed_set = set(listed)
        problems.extend('unlisted ' + path for path in sorted_paths(entries) if path not in listed_set)
        add('manifest.entries', 'fail' if problems else 'pass',
            _summarize(problems) if problems else '%d entries match their hashes' % len(listed))

    if mb is None:
        add('manifest.merkle_root', 'fail', 'manifest unreadable')
    else:
        root = 'sha256:' + tree_hash([leaf_hash_of(e) for e in mb['entries']]).hex()
        same = root == mb['merkleRoot']
        add('manifest.merkle_root', 'pass' if same else 'fail',
            'Merkle root recomputed' if same else 'Merkle root does not match the entries')

    # The export receipt.
    receipt_ok, rb, detail = check_signed(pkg['receipt'], 'ExportReceipt', 'records', trust, revoked_keys)
    add('receipt.signature', 'pass' if receipt_ok else 'fail', detail)
    if rb is None or mb is None:
        add('receipt.binding', 'fail', 'receipt or manifest unreadable')
    else:
        problems = []
        if rb['manifest'] != try_hash(pkg['manifest']):
            problems.append('manifest')
        if rb['packageId'] != mb['packageId']:
            problems.append('package id')
        if rb['merkleRoot'] != mb['merkleRoot']:
            problems.append('Merkle root')
        if rb['entryCount'] != len(mb['entries']):
            problems.append('entry count')
        if rb['revocationList'] != revocation_list_hash:
            problems.append('revocation list')
        add('receipt.binding', 'fail' if problems else 'pass',
            'receipt does not match the package: ' + ', '.join(problems) if problems
            else 'receipt binds this manifest, Merkle root and revocation list')

    # The signed Proof Spine records inside the package.
    gate_envelope = entries.get(PATH_GATE, MISSING)
    gate_ok, gb, detail = check_signed(gate_envelope, 'ReleaseGateEvaluation', 'records', trust, revoked_keys)
    add('record.release_gate_evaluation.signature', 'pass' if gate_ok else 'fail', detail)
    replay_ok, pb, detail = check_signed(entries.get(PATH_REPLAY, MISSING), 'ReplayVerification', 'records', trust, revoked_keys)
    add('record.replay_verification.signature', 'pass' if replay_ok else 'fail', detail)
    ledger_ok, lb, detail = check_signed(entries.get(PATH_LEDGER, MISSING), 'MatterLedgerRecord', 'records', trust, revoked_keys)
    add('record.matter_ledger_record.signature', 'pass' if ledger_ok else 'fail', detail)
    gate_hash = None if gate_envelope is MISSING else try_hash(gate_envelope)

    if mb is None or gb is None or lb is None:
        add('records.same_subject', 'fail', 'a record is unreadable')
    elif (gb['matterId'] != mb['matterId'] or lb['matterId'] != mb['matterId']
          or gb['actionId'] != mb['actionId'] or lb['actionId'] != mb['actionId']):
        add('records.same_subject', 'fail', 'the records describe different matters or actions')
    else:
        add('records.same_subject', 'pass', 'matter %s, action %s' % (mb['matterId'], mb['actionId']))

    # Replay: resolve the recorded inputs by hash and re-run the decision function.
    resolved = None
    if gb is None:
        add('gate.inputs_resolve', 'fail', 'gate evaluation unreadable')
    else:
        ins = gb['inputs']
        candidate = {
            'now': ins['now'],
            'registeredPolicyHash': ins['registeredPolicyHash'],
            'policy': resolve(ins['policy'], 'Policy'),
            'matter': ins['matter'],
            'action': resolve(ins['action'], 'ProtectedAction'),
            'approvals': [resolve(ref, 'Approval') for ref in ins['approvals']],
            'consents': [resolve(ref, 'Consent') for ref in ins['consents']],
            'redactionReviews': [resolve(ref, 'RedactionReview') for ref in ins['redactionReviews']],
            'revocations': [resolve(ref, 'Revocation') for ref in ins['revocations']],
            'executionCount': ins['executionCount'],
        }
        records = ([candidate['policy'], candidate['action']] + candidate['approvals'] + candidate['consents']
                   + candidate['redactionReviews'] + candidate['revocations'])
        missing = sum(1 for r in records if r is None)
        if missing:
            add('gate.inputs_resolve', 'fail', '%d of %d referenced records are not in the package' % (missing, len(records)))
        else:
            resolved = candidate
            add('gate.inputs_resolve', 'pass', '%d supporting records resolved by hash' % len(records))

    if resolved is None:
        add('gate.replay', 'fail', 'cannot replay: the recorded inputs did not resolve')
    else:
        again = evaluate_gate(resolved)
        same = (canonicalize({'decision': again['decision'], 'checks': again['checks']})
                == canonicalize({'decision': gb['decision'], 'checks': gb['checks']}))
        add('gate.replay', 'pass' if same else 'fail',
            '%s reproduces %s on the recorded inputs' % (DECISION_FUNCTION, gb['decision']) if same
            else '%s gives %s on the recorded inputs, not the recorded result' % (DECISION_FUNCTION, again['decision']))

    if gb is None:
        add('gate.permit', 'fail', 'gate evaluation unreadable')
    elif gb['decision'] == 'PERMIT':
        add('gate.permit', 'pass', 'the release gate permitted this action')
    else:
        failed = ', '.join(c['id'] for c in gb['checks'] if not c['pass'])
        add('gate.permit', 'fail', 'the release gate denied this action (%s)' % failed)

    if pb is None or gb is None:
        add('replay.binding', 'fail', 'replay verification or gate evaluation unreadable')
    elif pb['evaluation'] != gate_hash:
        add('replay.binding', 'fail', 'the replay verification is about a different gate evaluation')
    elif pb['reproduced'] is not True or pb['decision'] != gb['decision']:
        add('replay.binding', 'fail', 'the replay verification does not confirm the recorded decision')
    else:
        add('replay.binding', 'pass', 'the server-side replay confirmed the recorded decision')

    # The matter ledger: walk the hash chain back from the signed head.
    events = None
    if lb is None:
        add('ledger.chain', 'fail', 'matter ledger record unreadable')
    elif lb['eventCount'] > len(entries):
        add('ledger.chain', 'fail', 'the event count exceeds the package')
    else:
        backwards, digest, broken = [], lb['head'], None
        for i in range(lb['eventCount']):
            found = by_hash.get(digest)
            if found is None or not conforms_to(found[1], 'MatterEvent'):
                broken = 'event %d is missing or malformed' % (lb['eventCount'] - i)
                break
            backwards.append(found[1])
            digest = found[1]['prevHash']
        if broken is None and digest != GENESIS:
            broken = 'the chain does not begin at genesis'
        if broken is None:
            forwards = backwards[::-1]
            for i, e in enumerate(forwards):
                if e['seq'] != i + 1:
                    broken = 'event %d carries sequence number %d' % (i + 1, e['seq'])
                elif e['matterId'] != lb['matterId'] or e['actionId'] != lb['actionId']:
                    broken = 'event %d belongs to another matter or action' % (i + 1)
                elif i > 0 and e['at'] < forwards[i - 1]['at']:
                    broken = 'event %d is earlier than the event before it' % (i + 1)
                if broken is not None:
                    break
            if broken is None:
                events = forwards
        add('ledger.chain', 'pass' if broken is None else 'fail',
            broken if broken is not None else '%d events hash-chained from genesis to the signed head' % lb['eventCount'])

    if events is None:
        add('ledger.transitions', 'fail', 'the ledger chain did not verify')
    elif gb is None:
        add('ledger.transitions', 'fail', 'gate evaluation unreadable')
    else:
        problems = []
        if events[0]['from'] is not None or events[0]['to'] != 'draft':
            problems.append('the first event does not create a draft')
        for i in range(1, len(events)):
            source, target = events[i]['from'], events[i]['to']
            if source != events[i - 1]['to']:
                problems.append('event %d starts from %s, not %s' % (i + 1, source, events[i - 1]['to']))
            elif target not in TRANSITIONS[source]:
                problems.append('event %d: %s → %s is not an edge of the state machine' % (i + 1, source, target))
        last = events[-1]
        if last['to'] != lb['state']:
            problems.append('the signed ledger state is not the state of the last event')
        if last['to'] not in ('released', 'verified'):
            problems.append('the action ended %s, not released' % last['to'])
        if sum(1 for e in events if e['to'] == 'executing') != 1:
            problems.append('the action did not execute exactly once')
        authorized = next((e for e in events if e['to'] == 'authorized'), None)
        if authorized is None or gate_hash is None or gate_hash not in authorized['refs']:
            problems.append('the authorization does not rest on this gate evaluation')
        submitted = next((e for e in events if e['to'] == 'evidence_pending'), None)
        if submitted is None or gb['inputs']['action'] not in submitted['refs']:
            problems.append('the evaluated action is not the version that was submitted')
        add('ledger.transitions', 'fail' if problems else 'pass',
            _summarize(problems) if problems else ' → '.join(e['to'] for e in events))

    # Documents: disclosed ones must match their salted commitments; withheld ones are a gap.
    action = None if resolved is None else resolved['action']
    if action is None or not conforms_to(action, 'ProtectedAction'):
        add('documents.commitments', 'fail', 'the authorized action is unreadable')
    else:
        committed = {d['commitment'] for d in action['documents']}
        problems = []
        for path in sorted_paths(entries):
            value = entries[path]
            if is_object(value) and value.get('type') == 'Document' and try_hash(value) not in committed:
                problems.append('%s is not a document of the authorized action' % path)
        withheld = 0
        for doc in action['documents']:
            found = by_hash.get(doc['commitment'])
            if found is None:
                withheld += 1
            elif not conforms_to(found[1], 'Document') or found[1]['name'] != doc['name']:
                problems.append('%s does not match the commitment for %s' % (found[0], doc['name']))
        if problems:
            add('documents.commitments', 'fail', _summarize(problems))
        elif withheld:
            add('documents.commitments', 'gap', '%d of %d documents withheld; only their salted commitments are present'
                % (withheld, len(action['documents'])))
        else:
            add('documents.commitments', 'pass', '%d documents disclosed and match their commitments' % len(action['documents']))

    # Nothing in the package may have been revoked, except what the gate already took into account.
    accounted = {r['targetHash'] for r in (resolved['revocations'] if resolved is not None else [])
                 if conforms_to(r, 'Revocation')}
    present = [h for h in list(by_hash) + [try_hash(pkg['manifest']), try_hash(pkg['receipt'])] if h is not None]
    hits = [h for h in present if h in revoked_records and h not in accounted]
    add('revocation.records', 'fail' if hits else 'pass',
        '%d record(s) in this package have been revoked' % len(hits) if hits
        else 'nothing in this package has been revoked since the decision')

    subject = None if mb is None else {'packageId': mb['packageId'], 'matterId': mb['matterId'],
                                       'actionId': mb['actionId'], 'manifestHash': try_hash(pkg['manifest'])}
    return _finish('package', checks, subject, fail_closed)


# ── Inclusion proof verification ────────────────────────────────────────────

def verify_inclusion_proof(data, trust, revocations=None, fail_closed=False):
    checks = []

    def add(check_id, status, detail):
        checks.append({'id': check_id, 'status': status, 'detail': detail})

    ok, proof, why = parse_json(data)
    if not ok or not conforms_to(proof, 'InclusionProof'):
        add('proof.parse', 'fail', 'not a proofspine-inclusion/1 proof' if ok else why)
        return _finish('inclusion', checks, None, fail_closed)
    add('proof.parse', 'pass', 'inclusion proof for ' + proof['path'])
    status, current_list, detail = check_current_revocations(revocations, trust, None)
    add('revocation_list.current', status, detail)
    revoked_keys = {k['keyId'] for k in current_list['revokedKeys']} if current_list is not None else set()
    revoked_records = {r['hash'] for r in current_list['revokedRecords']} if current_list is not None else set()

    receipt_ok, rb, detail = check_signed(proof['receipt'], 'ExportReceipt', 'records', trust, revoked_keys)
    add('receipt.signature', 'pass' if receipt_ok else 'fail', detail)
    record_hash = try_hash(proof['record'])
    if rb is None:
        add('proof.inclusion', 'fail', 'receipt unreadable')
    elif record_hash is None:
        add('proof.inclusion', 'fail', 'the record has no canonical form')
    elif len(proof['auditPath']) > 64:
        add('proof.inclusion', 'fail', 'the audit path is too long')
    else:
        leaf = leaf_hash_of({'path': proof['path'], 'hash': record_hash})
        path = [bytes.fromhex(h[7:]) for h in proof['auditPath']]
        holds = inclusion_holds(leaf, proof['leafIndex'], rb['entryCount'], path, bytes.fromhex(rb['merkleRoot'][7:]))
        add('proof.inclusion', 'pass' if holds else 'fail',
            '%s is entry %d of %d under the signed Merkle root' % (proof['path'], proof['leafIndex'] + 1, rb['entryCount'])
            if holds else 'the audit path does not lead to the signed Merkle root')
    revoked = record_hash is not None and record_hash in revoked_records
    add('revocation.records', 'fail' if revoked else 'pass',
        'this record has been revoked' if revoked else 'the record has not been revoked')
    subject = None if rb is None else {'packageId': rb['packageId'], 'matterId': None, 'actionId': None,
                                       'manifestHash': rb['manifest']}
    return _finish('inclusion', checks, subject, fail_closed)


def verify_file(data, trust, revocations=None, fail_closed=False):
    """Verify an evidence package or an inclusion proof, whichever the file is."""
    ok, value, _ = parse_json(data)
    if ok and is_object(value) and value.get('format') == 'proofspine-inclusion/1':
        return verify_inclusion_proof(data, trust, revocations, fail_closed)
    return verify_package(data, trust, revocations, fail_closed)


# ── Command line ────────────────────────────────────────────────────────────

RESULT = {'pass': 'VERIFIED', 'gaps': 'VERIFIED WITH GAPS', 'fail': 'FAILED'}


def format_report(name, report):
    lines = ['%s  (%s, %s)' % (name, report['kind'], VERIFIER)]
    for c in report['checks']:
        lines.append('  %-4s  %-42s %s' % (c['status'].upper(), c['id'], c['detail']))
    count = lambda s: sum(1 for c in report['checks'] if c['status'] == s)  # noqa: E731
    gaps = count('gap')
    lines.append('  result: %s  (%d passed, %d %s, %d failed)' % (
        RESULT[report['status']], count('pass'), gaps, 'gap' if gaps == 1 else 'gaps', count('fail')))
    return '\n'.join(lines)


class _Parser(argparse.ArgumentParser):
    def error(self, message):
        raise UsageError(message)


def main(argv):
    parser = _Parser(prog='proofspine_verify.py', description='Verify ProofSpine evidence offline.')
    parser.add_argument('files', nargs='+', metavar='FILE')
    parser.add_argument('--trust', required=True, help='the public keys you trust (proofspine-trust/1)')
    parser.add_argument('--revocations', help='the current signed revocation list')
    parser.add_argument('--fail-closed', action='store_true', help='treat every gap in the evidence as a failure')
    parser.add_argument('--json', action='store_true', help='print machine-readable reports')
    args = parser.parse_args(argv)

    def read(path):
        try:
            with open(path, 'rb') as handle:
                return handle.read()
        except OSError as error:
            raise UsageError('cannot read %s: %s' % (path, error.strerror))

    trust = load_trust(read(args.trust))
    revocations = read(args.revocations) if args.revocations is not None else None
    reports = []
    for name in args.files:
        report = verify_file(read(name), trust, revocations, args.fail_closed)
        reports.append(dict({'file': name}, **report))
    if args.json:
        sys.stdout.write(json.dumps(reports, indent=2, ensure_ascii=False) + '\n')
    else:
        sys.stdout.write('\n\n'.join(format_report(r['file'], r) for r in reports) + '\n')
    return 0 if all(r['status'] != 'fail' for r in reports) else 1


if __name__ == '__main__':
    try:
        sys.exit(main(sys.argv[1:]))
    except UsageError as error:
        sys.stderr.write(str(error) + '\n')
        sys.exit(2)
