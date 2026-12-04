#!/usr/bin/env node
// V18-TEST-002: seeded, reproducible 10,000-case cross-language DIFFERENTIAL
// check of the independent Python verifier's gate, scan and canonicalization primitives.
// This is NOT 10,000 whole-package verification cases (the requirement remains pending).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRegister, fileDivergenceFinding, parseRegister, serializeRegister } from '../core/findings.js';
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
// RFC-069: with --findings <register-path>, a cross-language divergence
// also files a Verifier Finding (status raised) in the operator register —
// the divergence stops being a one-shot verdict that evaporates. The run
// still fails (exit 1) when any divergence occurred; without --findings the
// behaviour is unchanged (throw on the first mismatch).
const findingsArg=process.argv.indexOf('--findings');
const findingsPath=findingsArg>=0?process.argv[findingsArg+1]:null;
if(findingsArg>=0&&!findingsPath)throw new Error('--findings needs a register file path');
let mismatches=0;
for(let i=0;i<cases.length;i++){
  try{assert.deepEqual(JSON.parse(outputs[i]),expected[i]);}
  catch(e){
    if(!findingsPath)throw new Error(`Cross-language mismatch at index ${i}, kind ${cases[i].kind}: ${e.message}\nCase ${JSON.stringify(cases[i]).slice(0,1000)}`);
    mismatches++;
    const reg=existsSync(findingsPath)?parseRegister(readFileSync(findingsPath,'utf8')):createRegister();
    fileDivergenceFinding(reg,{findingId:`finding_${randomUUID().replaceAll('-','')}`,subjectRef:`differential-check:${cases[i].kind}`,observed:`Cross-language mismatch at index ${i}, kind ${cases[i].kind}: the JavaScript and Python verifier primitives disagree.`,expected:'Identical outputs from the JavaScript and Python implementations.',runRef:'check:differential',actor:'differential-check',at:new Date().toISOString(),severityProposed:'high'});
    writeFileSync(findingsPath,serializeRegister(reg)+'\n');
  }
}
if(mismatches>0){console.error(`differential check: ${mismatches} divergence(s) filed as findings in ${findingsPath}`);process.exit(1);}
const report={tool:'scripts/differential-check.mjs',status:'PASS',seed,total:cases.length,families,
  inputSha256:createHash('sha256').update(payload).digest('hex'),pythonOutputSha256:createHash('sha256').update(run.stdout).digest('hex'),
  limitations:['tests independent verifier primitives rather than 10,000 complete evidence packages','does not run against an HTTP API']};
if(process.argv[2]==='--out'){if(!process.argv[3])throw new Error('--out needs file');writeFileSync(process.argv[3],JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report,null,2));
