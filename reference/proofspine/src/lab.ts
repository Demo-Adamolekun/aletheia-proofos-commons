/**
 * The verification lab: tampered copies of a genuine evidence package, each
 * checked by both offline verifiers, side by side. Every tampered copy must
 * fail, the checks named for it must catch it, and the two verifiers must
 * agree on every check. Exits 1 if anything else happens.
 *
 *   node src/lab.ts
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runScenario } from './scenario.ts';
import { TAMPERS } from './tampers.ts';

interface Report {
  readonly status: 'pass' | 'gaps' | 'fail';
  readonly checks: readonly { readonly id: string; readonly status: string }[];
}

interface Case {
  readonly name: string;
  readonly file: string;
  readonly revocations: string;
  /** Checks that must fail; none for the genuine package. */
  readonly mustFail: readonly string[];
}

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const LAB = fileURLToPath(new URL('../out/lab/', import.meta.url));
const VERIFIERS = [
  { name: 'JavaScript', command: process.execPath, script: fileURLToPath(new URL('../verifiers/js/proofspine-verify.mjs', import.meta.url)) },
  { name: 'Python', command: process.env.PYTHON ?? 'python3', script: fileURLToPath(new URL('../verifiers/python/proofspine_verify.py', import.meta.url)) },
];
const RESULT = { pass: 'VERIFIED', gaps: 'VERIFIED WITH GAPS', fail: 'FAILED' } as const;
const say = (line = '') => process.stdout.write(`${line}\n`);
const show = (path: string) => relative(ROOT, path);
const write = (name: string, value: unknown) => {
  const path = `${LAB}${name}`;
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
  return path;
};
const failedChecks = (report: Report) => report.checks.filter((c) => c.status === 'fail').map((c) => c.id);
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

mkdirSync(LAB, { recursive: true });
const s = await runScenario();
const trust = write('trust.json', s.trust);
const current = write('revocation-list.json', s.revocationList);
s.spine.revokeKey('records', 'the records signing key was exposed');
const keyRevoked = write('revocation-list.key-revoked.json', s.spine.currentRevocationList());
const genuine = write('0-genuine.json', s.evidence);

const cases: Case[] = [
  { name: 'the genuine package, unchanged', file: genuine, revocations: current, mustFail: [] },
  ...TAMPERS.map((tamper, i) => ({
    name: tamper.name,
    file: write(`${i + 1}-${slug(tamper.name)}.json`, tamper.apply(s.evidence)),
    revocations: current,
    mustFail: tamper.mustFail,
  })),
  {
    name: 'the genuine package, after its signing key is revoked',
    file: genuine,
    revocations: keyRevoked,
    mustFail: ['manifest.signature', 'receipt.signature', 'record.release_gate_evaluation.signature'],
  },
];

/** One verifier's report on one file, or why it could not run. */
function run(verifier: (typeof VERIFIERS)[number], c: Case): Report | string {
  const result = spawnSync(verifier.command, [verifier.script, c.file, '--trust', trust, '--revocations', c.revocations, '--json'], { encoding: 'utf8' });
  if (result.error) return `could not run ${verifier.command}: ${result.error.message}`;
  if (result.status !== 0 && result.status !== 1) return `exited ${result.status}: ${result.stderr.trim()}`;
  return (JSON.parse(result.stdout) as Report[])[0]!;
}

say('Tamper lab: copies of a genuine evidence package, each with one change, checked offline by both verifiers.');
say();
const problems: string[] = [];
cases.forEach((c, i) => {
  say(`${i + 1}. ${c.name}`);
  say(`   ${show(c.file)}${c.revocations === keyRevoked ? `  (with ${show(keyRevoked)})` : ''}`);
  const reports = VERIFIERS.map((verifier) => {
    const report = run(verifier, c);
    const summary = typeof report === 'string' ? report : `${RESULT[report.status].padEnd(8)}  ${failedChecks(report).join(', ')}`;
    say(`   ${verifier.name.padEnd(10)}  ${summary}`.trimEnd());
    return report;
  });
  for (const [j, report] of reports.entries()) {
    if (typeof report === 'string') {
      problems.push(`${c.name}: the ${VERIFIERS[j]!.name} verifier did not run`);
      continue;
    }
    const wanted = c.mustFail.length === 0 ? report.status === 'pass' : c.mustFail.every((id) => failedChecks(report).includes(id));
    if (!wanted) problems.push(`${c.name}: the ${VERIFIERS[j]!.name} verifier did not give the expected result`);
  }
  const [js, py] = reports;
  if (typeof js !== 'string' && typeof py !== 'string') {
    const same = JSON.stringify([js!.status, js!.checks.map((x) => [x.id, x.status])]) === JSON.stringify([py!.status, py!.checks.map((x) => [x.id, x.status])]);
    say(`   ${same ? `the verifiers agree on all ${js!.checks.length} checks` : 'THE VERIFIERS DISAGREE'}`);
    if (!same) problems.push(`${c.name}: the verifiers disagree`);
  }
  say();
});

if (problems.length === 0) {
  say(`All ${cases.length} cases came out as expected, and the two verifiers agreed on every check.`);
} else {
  for (const problem of problems) say(`PROBLEM  ${problem}`);
  process.exitCode = 1;
}
say();
say('Run one yourself, from this directory, to see every check:');
say(`  node verifiers/js/proofspine-verify.mjs ${show(cases[2]!.file)} --trust ${show(trust)} --revocations ${show(current)}`);
