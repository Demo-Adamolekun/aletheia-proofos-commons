/**
 * "The advisory layer has no path to the gate or executor": checked on the
 * import graph, so it holds for any advisor added to src/server/advisory,
 * template or AI.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { MatterFacts, Recommendation } from '../src/server/advisory/advisor.ts';
import { TemplateAdvisor } from '../src/server/advisory/template-advisor.ts';
import { newSpine, PEOPLE } from '../src/scenario.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ADVISORY = join(ROOT, 'src', 'server', 'advisory');
const PROOF_SPINE = join(ROOT, 'src', 'server', 'proofspine');
/** The one Proof Spine module an advisor may use: hashing, which decides nothing. */
const ALLOWED_MODULES = new Set([join(PROOF_SPINE, 'canonical.ts')]);
const ALLOWED_BUILTINS = new Set(['node:crypto']);
const FORBIDDEN = ['gate', 'executor', 'keys', 'authorization', 'records', 'evidence', 'proofspine', 'revocation', 'ledger', 'merkle', 'schema'];
const RUNTIME_LOADING = [/\bimport\s*\(/, /\brequire\s*\(/, /\bcreateRequire\b/, /\beval\s*\(/, /\bnew\s+Function\b/];

const STATIC_IMPORT = /(?:^|[;\n])\s*(?:import|export)\s+(?:type\s+)?(?:[\w$*{}\s,]+?\s+from\s+)?['"]([^'"]+)['"]/g;

/** The module specifiers a source file imports or re-exports. */
function importsOf(source: string): string[] {
  return [...source.matchAll(STATIC_IMPORT)].map((match) => match[1]!);
}

/** Every module reachable from the entries by static imports, and the packages and built-ins they import. */
function closure(entries: readonly string[]): { modules: Set<string>; external: Set<string> } {
  const modules = new Set<string>();
  const external = new Set<string>();
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (modules.has(file)) continue;
    modules.add(file);
    for (const specifier of importsOf(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('.')) queue.push(resolve(dirname(file), specifier));
      else external.add(specifier);
    }
  }
  return { modules, external };
}

const advisoryModules = readdirSync(ADVISORY)
  .filter((name) => name.endsWith('.ts'))
  .map((name) => join(ADVISORY, name));
const reach = closure(advisoryModules);

test('the import scanner finds every form of import', () => {
  const source = [
    "import assert from 'node:assert';",
    "import type { A } from './a.ts';",
    'import {',
    '  b,',
    '  type C,',
    "} from './b.ts';",
    "import * as d from './d.ts';",
    "import './side-effect.ts';",
    "export { e } from './e.ts';",
    "export * from './f.ts';",
    "export type { G } from './g.ts';",
    "const label = 'not an import';",
  ].join('\n');
  assert.deepEqual(importsOf(source), ['node:assert', './a.ts', './b.ts', './d.ts', './side-effect.ts', './e.ts', './f.ts', './g.ts']);
});

test('the advisory layer cannot reach the gate, the executor, the keys, the state machine or the records', () => {
  assert.ok(advisoryModules.length >= 2, 'no advisory modules found');
  assert.ok(reach.modules.has(join(PROOF_SPINE, 'canonical.ts')), 'the scanner did not follow the advisor’s imports');
  for (const name of FORBIDDEN) {
    assert.ok(!reach.modules.has(join(PROOF_SPINE, `${name}.ts`)), `the advisory layer reaches src/server/proofspine/${name}.ts`);
  }
  for (const module of reach.modules) {
    assert.ok(module.startsWith(ADVISORY + sep) || ALLOWED_MODULES.has(module), `the advisory layer reaches ${relative(ROOT, module)}`);
  }
  for (const specifier of reach.external) {
    assert.ok(ALLOWED_BUILTINS.has(specifier), `the advisory layer imports ${specifier}`);
  }
});

test('nothing in the advisory layer loads code at run time', () => {
  for (const module of reach.modules) {
    const source = readFileSync(module, 'utf8');
    for (const pattern of RUNTIME_LOADING) assert.doesNotMatch(source, pattern, `${relative(ROOT, module)} loads code at run time`);
  }
});

const FACTS: MatterFacts = {
  matterId: 'M-1',
  title: 'a benefits review (fictional)',
  kind: 'benefits_review',
  recipient: 'the representative (fictional)',
  documents: ['letter.txt'],
  consentOnFile: true,
};

test('recommendations are advisory only, and the same facts always give the same recommendation', () => {
  const advisor = new TemplateAdvisor();
  const [recommendation] = advisor.recommend(FACTS);
  assert.ok(recommendation);
  assert.equal(recommendation.advisoryOnly, true);
  assert.ok(Object.isFrozen(recommendation));
  assert.deepEqual(advisor.recommend(structuredClone(FACTS)), [recommendation]);
  assert.deepEqual(new TemplateAdvisor().recommend(FACTS), [recommendation]);
  assert.notEqual(advisor.recommend({ ...FACTS, recipient: 'someone else' })[0]!.recommendationId, recommendation.recommendationId);
  assert.deepEqual(advisor.recommend({ ...FACTS, kind: 'something without a template' }), []);
});

test('adopting a recommendation gives the person who adopted it a draft, and nothing more', () => {
  const spine = newSpine();
  spine.openMatter(FACTS.matterId, FACTS.title);
  const [recommendation] = new TemplateAdvisor().recommend(FACTS);
  const action = spine.adoptRecommendation(recommendation!, PEOPLE.caseworker, [{ name: 'letter.txt', content: 'Decision (fictional).\n' }]);

  assert.equal(spine.state(action.actionId), 'draft');
  assert.equal(action.proposerId, PEOPLE.caseworker);
  assert.deepEqual(action.adoptedFrom, { recommendationId: recommendation!.recommendationId, advisor: 'template-advisor/1', advisoryOnly: true });
  assert.equal(spine.events(action.actionId).length, 1);
  assert.equal(spine.store.approvals.length, 0);

  // It takes the same path as any other proposal, and the gate owes it nothing.
  spine.submitForEvidence(action.actionId, PEOPLE.caseworker);
  spine.requestEvaluation(action.actionId, PEOPLE.caseworker);
  const evaluation = spine.evaluate(action.actionId);
  assert.equal(evaluation.body.decision, 'DENY');
  assert.deepEqual(
    evaluation.body.checks.filter((c) => !c.pass).map((c) => `${c.id}:${c.reason}`),
    ['distinct_approvals_sufficient:insufficient_distinct_approvals', 'consent_in_order:consent_missing', 'redaction_review_in_order:redaction_review_missing'],
  );
});

test('a recommendation that is not advisory only is refused', () => {
  const spine = newSpine();
  spine.openMatter(FACTS.matterId, FACTS.title);
  const [recommendation] = new TemplateAdvisor().recommend(FACTS);
  const forged = { ...recommendation!, advisoryOnly: false } as unknown as Recommendation;
  assert.throws(() => spine.adoptRecommendation(forged, PEOPLE.caseworker, []), /only advisory recommendations can be adopted/);
  assert.equal(spine.store.actions.size, 0);
});
