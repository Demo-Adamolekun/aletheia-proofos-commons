/**
 * One format, three implementations: the record schemas in
 * src/server/proofspine/schemas.json are embedded verbatim in both verifiers,
 * so that each verifier stays a single file with no dependencies.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SCHEMAS, SCHEMAS_PATH } from '../src/server/proofspine/schema.ts';
import { JS_VERIFIER, PY_VERIFIER } from './helpers.ts';

const schemasText = readFileSync(SCHEMAS_PATH, 'utf8');

/** The schema text a verifier embeds between its BEGIN and END SCHEMAS markers, inside the given quotes. */
function embedded(file: string, open: string, close: string): string {
  const source = readFileSync(file, 'utf8');
  const block = source.slice(source.indexOf('BEGIN SCHEMAS'), source.indexOf('END SCHEMAS'));
  assert.ok(block.length > 0, `${file} has no schema block`);
  return block.slice(block.indexOf(open) + open.length, block.lastIndexOf(close));
}

test('the schema text can be embedded safely in a JavaScript template literal and a Python raw string', () => {
  assert.doesNotMatch(schemasText, /[`\\]|\$\{|'''/);
});

test('the JavaScript verifier embeds schemas.json verbatim', () => {
  assert.equal(embedded(JS_VERIFIER, 'JSON.parse(`', '`);').trim(), schemasText.trim());
});

test('the Python verifier embeds schemas.json verbatim', () => {
  assert.equal(embedded(PY_VERIFIER, "json.loads(r'''", "''')").trim(), schemasText.trim());
});

test('every record type the service signs or exports has a schema', () => {
  for (const name of [
    'Envelope', 'TrustFile', 'Policy', 'ProtectedAction', 'Approval', 'Consent', 'RedactionReview', 'Revocation', 'Document',
    'ReleaseGateEvaluation', 'ReplayVerification', 'MatterEvent', 'MatterLedgerRecord', 'VerificationManifest', 'ExportReceipt',
    'RevocationList', 'Package', 'InclusionProof',
  ]) {
    assert.ok(name in SCHEMAS, name);
  }
});
