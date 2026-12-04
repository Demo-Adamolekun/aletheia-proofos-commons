/**
 * Record formats. schemas.json is the one definition of every record and
 * package format; both offline verifiers embed a byte-identical copy, and
 * test/formats.test.ts fails if any copy drifts. The vocabulary is kept tiny
 * so that three implementations can agree on it exactly:
 *
 *   str (non-empty text)  text  int (safe, ≥ 0)  posint (≥ 1)  bool
 *   hash (sha256:<64 hex>)  hex64  hex128  time (UTC, ms)  state  obj  any
 *   {const}  {enum}  {nullable}  {list}  {ref}  {object}  (exact key set)
 */
import { readFileSync } from 'node:fs';
import { STATES } from './authorization.ts';

export type Spec =
  | string
  | { readonly ref: string }
  | { readonly const: string | number | boolean }
  | { readonly enum: readonly string[] }
  | { readonly nullable: Spec }
  | { readonly list: Spec }
  | { readonly object: { readonly [field: string]: Spec } };

export const SCHEMAS_PATH = new URL('./schemas.json', import.meta.url);

export const SCHEMAS: { readonly [name: string]: Spec } = JSON.parse(readFileSync(SCHEMAS_PATH, 'utf8'));

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.isWellFormed();
const pattern = (re: RegExp) => (v: unknown) => typeof v === 'string' && re.test(v);
const STATE_NAMES: ReadonlySet<unknown> = new Set(STATES);

const PRIMITIVES: { readonly [name: string]: (v: unknown) => boolean } = {
  str: (v) => isText(v) && v.length > 0,
  text: isText,
  int: (v) => Number.isSafeInteger(v) && (v as number) >= 0,
  posint: (v) => Number.isSafeInteger(v) && (v as number) >= 1,
  bool: (v) => typeof v === 'boolean',
  hash: pattern(/^sha256:[0-9a-f]{64}$/),
  hex64: pattern(/^[0-9a-f]{64}$/),
  hex128: pattern(/^[0-9a-f]{128}$/),
  time: pattern(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/),
  state: (v) => STATE_NAMES.has(v),
  obj: isObject,
  any: () => true,
};

export function conforms(value: unknown, spec: Spec): boolean {
  if (typeof spec === 'string') {
    const check = PRIMITIVES[spec];
    if (check === undefined) throw new Error(`unknown primitive ${spec}`);
    return check(value);
  }
  if ('ref' in spec) return conformsTo(value, spec.ref);
  if ('const' in spec) return value === spec.const;
  if ('enum' in spec) return typeof value === 'string' && spec.enum.includes(value);
  if ('nullable' in spec) return value === null || conforms(value, spec.nullable);
  if ('list' in spec) return Array.isArray(value) && value.every((item) => conforms(item, spec.list));
  const fields = Object.keys(spec.object);
  return (
    isObject(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field) && conforms(value[field], spec.object[field]!))
  );
}

export function conformsTo(value: unknown, schema: string): boolean {
  const spec = SCHEMAS[schema];
  if (spec === undefined) throw new Error(`unknown schema ${schema}`);
  return conforms(value, spec);
}
