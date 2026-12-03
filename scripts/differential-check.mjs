#!/usr/bin/env node
// V18-TEST-002: seeded, reproducible 10,000-case cross-language DIFFERENTIAL
// check of the independent Python verifier's gate, scan and canonicalization primitives.
// F9 (v23 Phase 4): extended with structure-aware WHOLE-PACKAGE fuzzing —
// seeded mutations of a real evidence package run through BOTH verifiers
// (verifyPackage in-process; the Python verifier via
// scripts/python-package-driver.py); any disagreement on valid/errors
// fails this check, and CI runs this script (check:differential).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { decide } from '../core/gate-decision.js';
import { canonicalize } from '../core/canonical.js';
import { scanForEvidence } from '../core/redaction-scan.js';
import { defaultPolicyDefinition } from '../core/policy.js';

const seed=0xa17e18;
let r=seed;
function next(){r^=r<<13;r^=r>>>17;r^=r<<5;return r>>>0;}
function pick(a){return a[next()%a.length];}
function bool(){return (next()&1)===1;}
const policy=defaultPolicyDefinition();
const T='2026-11-21T15:00:00.000Z';
const before='2026-11-20T14:00:00.000Z';
const after='2026-11-22T14:00:00.000Z';
function approval(user,decision='approve'){
  return {id:'apr_'+user,recordHash:'1'.repeat(64),integrity:{recordHashValid:true,chainEventPresent:true},actionId:'a',actionRevision:1,payloadHash:'a'.repeat(64),
    policyId:'release-policy',policyVersion:1,reviewerId:user,reviewerActive:true,reviewerRoles:['reviewer'],decision,createdAt:before,expiresAt:after,revoked:false};
}
function base(){return {schema:'aletheia.gate-input/v1',phase:'execute',evaluatedAt:T,
  requester:{userId:'worker',active:true,roles:['reviewer']},matter:{id:'m',status:'open'},
  action:{id:'a',type:'release_records_to_third_party',status:'submitted',revision:1,payloadHash:'a'.repeat(64),payloadIntact:true,
    recipient:{kind:'third_party',name:'Synthetic',address:'contact@example.invalid'},proposedBy:'worker'},
  policy:{policyId:'release-policy',version:1,definitionHash:'f'.repeat(64),active:true,integrityVerified:true,activatedAt:'2026-11-01T00:00:00.000Z'},
  approvals:[approval('reviewer_A'),approval('reviewer_B')],
  consents:[{id:'c',recordHash:'3'.repeat(64),integrity:{recordHashValid:true,chainEventPresent:true},matterId:'m',scope:['release_records_to_third_party'],
    recipient:{kind:'third_party',name:'Synthetic',address:'contact@example.invalid'},grantedAt:before,expiresAt:null,revoked:false}],
  redaction:{findings:[],reviews:[{id:'r',recordHash:'2'.repeat(64),integrity:{recordHashValid:true,chainEventPresent:true},actionId:'a',actionRevision:1,
    payloadHash:'a'.repeat(64),reviewerId:'reviewer_A',reviewerActive:true,reviewerRoles:['reviewer'],decision:'cleared',acknowledgedFingerprints:[],createdAt:before}]},
  execution:{executionId:null,status:null}};}
const modifiers=[
 s=>{s.approvals[0].revoked=bool();}, s=>{s.approvals[1].revoked=bool();}, s=>{s.approvals[1].reviewerId=pick(['reviewer_A','reviewer_B','worker']);},
 s=>{s.approvals[0].decision=pick(['approve','reject']);}, s=>{s.approvals[1].decision=pick(['approve','reject']);},
 s=>{if(s.consents[0])s.consents[0].revoked=bool();}, s=>{if(s.consents[0])s.consents[0].scope=pick([[],['release_records_to_third_party'],['send_client_notice']]);},
 s=>{s.redaction.reviews[0].decision=pick(['cleared','changes_required']);}, s=>{s.redaction.reviews[0].reviewerId=pick(['worker','reviewer_A','reviewer_B']);},
 s=>{s.policy.active=bool();},s=>{s.policy.integrityVerified=bool();},s=>{s.requester.active=bool();},
 s=>{s.requester.roles=pick([['reviewer'],['caseworker'],['admin'],[]]);}, s=>{s.action.payloadIntact=bool();},
 s=>{s.action.recipient.kind=pick(['third_party','client','agency']);}, s=>{s.action.status=pick(['submitted','draft','executed']);},
 s=>{s.phase=pick(['execute','dispatch']);if(s.phase==='dispatch'){s.action.status='executed';s.execution={executionId:'exec',status:'pending_dispatch'};}},
 s=>{s.redaction.findings=[{category:'ssn',fingerprint:'ssn#1'}];}, s=>{s.approvals[0].integrity.chainEventPresent=bool();},
 s=>{s.policy.activatedAt=pick([before,T]);}, s=>{s.approvals[0].reviewerActive=bool();},
 s=>{s.approvals.push(approval('reviewer_C',pick(['approve','reject'])));}, s=>{s.consents=[];}
];
const texts=['Nothing personal.','Contact 555-123-4567.','A 123-456-789.','DOB: 12/15/1994','Visa A123456789','account number 1234567890',
 'SSN 123-45-6789.','VISA 4111 1111 1111 1111.','Email name@example.com','Unicode ‐ and ４１１１',
 'bare digits 12345678901234567890','This is a synthetic test document.'];
const chars=['x','Y','é','😀','a','\n','/','@','0','\t','\\','"'];
function genValue(depth=0){
  const t=depth>=3?next()%4:next()%6;
  switch(t){case 0:return null;case 1:return bool();case 2:return Number(next()%2000000)-1000000;
    case 3:return Array.from({length:next()%6},()=>pick(chars)).join('');
    case 4:return Array.from({length:next()%4},()=>genValue(depth+1));
    default:{const o={};for(let k=0;k<next()%4;k++){o['key_'+k+pick(chars)]=genValue(depth+1);}return o;}}
}
const cases=[];const expected=[];const families={decision:0,canonical:0,scan:0};
for(let i=0;i<10000;i++){
  const kind=i%10<4?'decision':i%10<8?'canonical':'scan';families[kind]++;
  if(kind==='decision'){
    const s=base();const mods=1+next()%8;
    for(let j=0;j<mods;j++)pick(modifiers)(s);
    cases.push({kind,snapshot:s,policy});expected.push(decide(s,policy));
  }else if(kind==='canonical'){
    const v=genValue();cases.push({kind,value:v});
    try{expected.push({ok:true,canonical:canonicalize(v)});}catch{expected.push({ok:false});}
  }else{
    let text='';for(let j=0,n=1+next()%6;j<n;j++)text+=pick(texts)+' '+pick(chars)+' ';
    cases.push({kind,text});expected.push(scanForEvidence(text));
  }
}
const payload=cases.map(c=>JSON.stringify(c)).join('\n')+'\n';
const run=spawnSync('python3',['-I','scripts/python-differential-driver.py'],{input:payload,encoding:'utf8',maxBuffer:96*1024*1024,timeout:120000});
if(run.error)throw run.error;
assert.equal(run.status,0,run.stderr.slice(-5000));
const outputs=run.stdout.trimEnd().split('\n');
assert.equal(outputs.length,cases.length,'Python driver did not return one result per case');
for(let i=0;i<cases.length;i++){
  try{assert.deepEqual(JSON.parse(outputs[i]),expected[i]);}
  catch(e){throw new Error(`Cross-language mismatch at index ${i}, kind ${cases[i].kind}: ${e.message}\nCase ${JSON.stringify(cases[i]).slice(0,1000)}`);}
}
const report={tool:'scripts/differential-check.mjs',status:'PASS',seed,total:cases.length,families,
  inputSha256:createHash('sha256').update(payload).digest('hex'),pythonOutputSha256:createHash('sha256').update(run.stdout).digest('hex'),
  limitations:['tests independent verifier primitives rather than 10,000 complete evidence packages','does not run against an HTTP API']};
if(process.argv[2]==='--out'){if(!process.argv[3])throw new Error('--out needs file');writeFileSync(process.argv[3],JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report,null,2));


// ---------------------------------------------------------------------------
// F9 whole-package fuzzing: mutate the v19 v2-001 package structurally.
import { readFileSync as _rf } from 'node:fs';
import { verifyPackage } from '../core/verify-core.js';
const basePkg = JSON.parse(_rf(new URL('../evidence/v19/conformance/v2-001.json', import.meta.url), 'utf8'));
const baseKeys = JSON.parse(_rf(new URL('../evidence/v19/conformance/trusted-keys.json', import.meta.url), 'utf8'));
let fr = 0x9f9;
function fnext(){fr^=fr<<13;fr^=fr>>>17;fr^=fr<<5;return fr>>>0;}
function fpick(a){return a[fnext()%a.length];}
const fclone=(o)=>JSON.parse(JSON.stringify(o));
function allPaths(o, prefix, out){
  if (Array.isArray(o)) { o.forEach((v,i)=>allPaths(v, `${prefix}[${i}]`, out)); }
  else if (o && typeof o === 'object') { for (const k of Object.keys(o)) allPaths(o[k], prefix ? `${prefix}.${k}` : k, out); }
  else out.push(prefix);
  return out;
}
function getPath(o, path){
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
  let cur = o; for (const p of parts) cur = cur[p]; return { parent: null, cur };
}
function setPath(o, path, value){
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
  let cur = o; for (let i=0;i<parts.length-1;i++) cur = cur[parts[i]];
  cur[parts[parts.length-1]] = value;
}
function delPath(o, path){
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
  let cur = o; for (let i=0;i<parts.length-1;i++) cur = cur[parts[i]];
  if (Array.isArray(cur)) cur.splice(Number(parts[parts.length-1]),1); else delete cur[parts[parts.length-1]];
}
const leafPaths = allPaths(basePkg, '', []);
const fuzzCases = [];
const FUZZ_N = Number(process.env.ALETHEIA_FUZZ_CASES ?? 300);
for (let i=0;i<FUZZ_N;i++){
  const pkg = fclone(basePkg);
  const nMut = 1 + (fnext()%3);
  for (let j=0;j<nMut;j++){
    const path = fpick(leafPaths);
    const kind = fnext()%4;
    try {
      if (kind===0) setPath(pkg, path, fpick([null, 0, 1, "tampered", true, [], {}]));
      else if (kind===1) { const v = getPath(pkg, path).cur; if (typeof v === 'string' && v.length>1) setPath(pkg, path, (v[0]==='A'?'B':'A')+v.slice(1)); else if (typeof v === 'number') setPath(pkg, path, v+1); else setPath(pkg, path, "tampered"); }
      else if (kind===2) delPath(pkg, path);
      else setPath(pkg, path, fpick(["ed25519:00000000000000000000000000000000", "Ed448", "0".repeat(64)]));
    } catch { /* path vanished after an earlier mutation in this case */ }
  }
  fuzzCases.push({ package: pkg, trustedKeys: baseKeys });
}
const jsResults = [];
for (const c of fuzzCases) {
  const rep = await verifyPackage(fclone(c.package), { trustedKeys: fclone(c.trustedKeys) });
  jsResults.push({ valid: rep.valid, errors: [...new Set(rep.checks.filter((x)=>!x.ok).map((x)=>x.id))].sort() });
}
const fuzzPayload = fuzzCases.map((c)=>JSON.stringify(c)).join('\n')+'\n';
const frun = spawnSync('python3', ['-I', 'scripts/python-package-driver.py'], { input: fuzzPayload, encoding: 'utf8', maxBuffer: 256*1024*1024, timeout: 600000 });
if (frun.error) throw frun.error;
assert.equal(frun.status, 0, (frun.stderr||'').slice(-5000));
const pyResults = frun.stdout.trimEnd().split('\n').map((l)=>JSON.parse(l));
assert.equal(pyResults.length, fuzzCases.length, 'Python package driver did not return one result per fuzz case');
let disagreements = 0;
for (let i=0;i<fuzzCases.length;i++){
  try { assert.deepEqual(pyResults[i], jsResults[i]); }
  catch (e) { disagreements++; if (disagreements<=3) console.error(`Whole-package disagreement at fuzz case ${i}: ${e.message}`); }
}
assert.equal(disagreements, 0, `${disagreements} whole-package disagreement(s) between the verifiers`);
console.log(JSON.stringify({ tool: 'scripts/differential-check.mjs (whole-package section)', status: 'PASS', cases: fuzzCases.length, disagreements }, null, 2));
