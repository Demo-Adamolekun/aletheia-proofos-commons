import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashOf } from '../src/server/proofspine/canonical.ts';
import { buildEvidencePackage, type EvidencePackage } from '../src/server/proofspine/evidence.ts';
import type { KeyService } from '../src/server/proofspine/keys.ts';
import type { ProofSpine } from '../src/server/proofspine/proofspine.ts';
import { signRecord, type MatterLedgerRecord, type ReplayVerification } from '../src/server/proofspine/records.ts';

export const JS_VERIFIER = fileURLToPath(new URL('../verifiers/js/proofspine-verify.mjs', import.meta.url));
export const PY_VERIFIER = fileURLToPath(new URL('../verifiers/python/proofspine_verify.py', import.meta.url));
export const PYTHON = process.env.PYTHON ?? 'python3';
export const havePython = spawnSync(PYTHON, ['--version']).status === 0;

export const bytes = (value: unknown): Buffer => Buffer.from(JSON.stringify(value), 'utf8');

export function scratchDir(): string {
  return mkdtempSync(join(tmpdir(), 'proofspine-test-'));
}

export function writeJson(dir: string, name: string, value: unknown): string {
  const path = join(dir, name);
  writeFileSync(path, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value));
  return path;
}

export interface Report {
  readonly file: string;
  readonly status: 'pass' | 'gaps' | 'fail';
  readonly checks: readonly { readonly id: string; readonly status: string; readonly detail: string }[];
}

/** Run one verifier's command line over many files and return its JSON reports. */
export function runCli(which: 'js' | 'py', files: readonly string[], args: readonly string[]): Report[] {
  const [command, script] = which === 'js' ? [process.execPath, JS_VERIFIER] : [PYTHON, PY_VERIFIER];
  const run = spawnSync(command, [script, ...files, ...args, '--json'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (run.status !== 0 && run.status !== 1) throw new Error(`${which} verifier exited ${run.status}: ${run.stderr}`);
  return JSON.parse(run.stdout) as Report[];
}

/** What the verifiers must agree on: the overall status and the status of every check, in order. */
export const outcome = (report: Report): string[] => [report.status, ...report.checks.map((c) => `${c.id}=${c.status}`)];

export const failed = (report: { checks: readonly { id: string; status: string }[] }): string[] =>
  report.checks.filter((c) => c.status === 'fail').map((c) => c.id);

/**
 * Package whatever the gate decided for an action, whatever state it ended in.
 * The service only packages released actions; conformance tests need DENY records too.
 */
export function forcePackage(spine: ProofSpine, keys: KeyService, actionId: string): EvidencePackage {
  const evaluation = spine.store.evaluations.get(actionId);
  const authorization = spine.store.authorizations.get(actionId);
  if (!evaluation || !authorization) throw new Error(`${actionId} was never evaluated`);
  const at = '2026-12-01T00:00:00.000Z';
  const replay = signRecord(keys, 'records', {
    type: 'ReplayVerification',
    version: 1,
    evaluation: hashOf(evaluation),
    decisionFunction: 'release-gate/1',
    replayedAt: at,
    reproduced: true,
    decision: evaluation.body.decision,
  } satisfies ReplayVerification);
  const ledgerRecord = signRecord(keys, 'records', {
    type: 'MatterLedgerRecord',
    version: 1,
    matterId: authorization.matterId,
    actionId,
    head: authorization.ledger.head,
    eventCount: authorization.ledger.events.length,
    state: authorization.state,
    recordedAt: at,
  } satisfies MatterLedgerRecord);
  return buildEvidencePackage(keys, {
    packageId: `pkg-${actionId}`,
    matterId: authorization.matterId,
    actionId,
    createdAt: at,
    exportedBy: 'user:conformance-test',
    recipient: 'conformance test',
    disclosure: 'full',
    gateEvaluation: evaluation,
    replayVerification: replay,
    matterLedgerRecord: ledgerRecord,
    events: authorization.ledger.events,
    supporting: spine.supportingEntries(evaluation.body.inputs),
    documents: spine.store.documents.get(actionId) ?? [],
    revocationList: spine.currentRevocationList(),
  });
}

/** A small seeded PRNG (mulberry32), so fuzz runs are reproducible. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One random structural change somewhere in a JSON document. */
export function mutateStructure(document: unknown, random: () => number): unknown {
  const root = { value: structuredClone(document) } as Record<string, unknown>;
  const slots: { parent: Record<string | number, unknown>; key: string | number }[] = [];
  const walk = (node: unknown) => {
    if (node === null || typeof node !== 'object') return;
    const container = node as Record<string | number, unknown>;
    for (const k of Object.keys(container)) {
      const key = Array.isArray(container) ? Number(k) : k;
      slots.push({ parent: container, key });
      walk(container[key]);
    }
  };
  walk(root);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const { parent, key } = pick(slots.slice(1)); // never replace the whole document
  const current = parent[key];
  switch (Math.floor(random() * 11)) {
    case 0: {
      if (typeof current === 'string' && current.length > 0) {
        const i = Math.floor(random() * current.length);
        parent[key] = current.slice(0, i) + String.fromCharCode(current.charCodeAt(i) ^ 1) + current.slice(i + 1);
      } else parent[key] = 'x';
      break;
    }
    case 1:
      parent[key] = null;
      break;
    case 2:
      parent[key] = typeof current === 'number' ? current + 1 : 7;
      break;
    case 3:
      if (Array.isArray(parent)) parent.splice(key as number, 1);
      else delete parent[key];
      break;
    case 4:
      parent[key] = Array.isArray(current) ? {} : [];
      break;
    case 5:
      if (Array.isArray(current) && current.length > 0) current.push(structuredClone(current[0]));
      else parent[key] = true;
      break;
    case 6:
      if (current !== null && typeof current === 'object' && !Array.isArray(current)) (current as Record<string, unknown>).extra = 1;
      else parent[key] = '1';
      break;
    case 7:
      parent[key] = 1.5;
      break;
    case 8:
      parent[key] = '\ud800 lone surrogate';
      break;
    case 9: {
      const other = pick(slots);
      parent[key] = structuredClone(other.parent[other.key]);
      break;
    }
    default: {
      const [a, b] = [pick(slots), pick(slots)];
      if (a.parent === b.parent && Array.isArray(a.parent)) [a.parent[a.key], b.parent[b.key]] = [b.parent[b.key], a.parent[a.key]];
      else parent[key] = 9007199254740993;
    }
  }
  return root.value;
}

/** One random change to the bytes of a serialized document. */
export function mutateText(text: string, random: () => number): string {
  const i = Math.floor(random() * text.length);
  const choices = ['"', '{', '}', ',', '0', 'a', '\\', ' ', '1.0', 'e9', 'é'];
  switch (Math.floor(random() * 3)) {
    case 0:
      return text.slice(0, i) + text.slice(i + 1);
    case 1:
      return text.slice(0, i) + choices[Math.floor(random() * choices.length)] + text.slice(i);
    default:
      return text.slice(0, i) + String.fromCharCode(text.charCodeAt(i) ^ 2) + text.slice(i + 1);
  }
}
