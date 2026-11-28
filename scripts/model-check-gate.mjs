#!/usr/bin/env node
// Bounded exhaustive state explorer exercising the actual v17/v18 release decision function.
// It checks one matter, one protected release, one proposer, two reviewers and one rejection author.
// It does NOT model concurrency, databases, identity providers or network dispatch.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { decide } from '../core/gate-decision.js';
import { defaultPolicyDefinition } from '../core/policy.js';

const policy = defaultPolicyDefinition();
const DATE = '2026-11-21T15:00:00.000Z';
const EARLIER = '2026-11-21T14:00:00.000Z';
const LATER = '2026-11-22T14:00:00.000Z';
const actions = ['approve_A','approve_B','revoke_A','revoke_B','reject_C','withdraw_rejection_C','consent','withdraw_consent','clear_redaction','disable_policy','execute','dispatch'];
const initial = { a:0, b:0, reject:0, consent:0, redaction:false, policy:true, executed:false, outcome:null, executePermit:false, dispatchPermit:false, approvalsAtExecute:0, rejectionAtExecute:false, consentAtDispatch:false };
function snapshot(s,phase) {
  const approval = (name,status,decision) => ({
    id:`approval_${name}`, recordHash:'1'.repeat(64),
    integrity:{recordHashValid:true,chainEventPresent:true}, actionId:'action',actionRevision:1,payloadHash:'a'.repeat(64),
    policyId:'release-policy',policyVersion:1,reviewerId:`reviewer_${name}`,reviewerActive:true,
    reviewerRoles:['reviewer'],decision,createdAt:EARLIER,expiresAt:LATER,revoked:status===2
  });
  const approvals=[];
  if(s.a!==0) approvals.push(approval('A',s.a,'approve'));
  if(s.b!==0) approvals.push(approval('B',s.b,'approve'));
  if(s.reject!==0) approvals.push(approval('C',s.reject,'reject'));
  return {
    schema:'aletheia.gate-input/v1',phase,evaluatedAt:DATE,
    requester:{userId:'reviewer_A',active:true,roles:['reviewer']},
    matter:{id:'matter',status:'open'},
    action:{id:'action',type:'release_records_to_third_party',status:phase==='execute'?'submitted':'executed',revision:1,payloadHash:'a'.repeat(64),payloadIntact:true,
      recipient:{kind:'third_party',name:'Synthetic agency',address:'test@agency.invalid'},proposedBy:'proposer'},
    policy:{policyId:'release-policy',version:1,definitionHash:'f'.repeat(64),active:s.policy,integrityVerified:true,activatedAt:'2026-11-01T00:00:00.000Z'},
    approvals,
    consents:s.consent===0?[]:[{id:'consent',recordHash:'2'.repeat(64),integrity:{recordHashValid:true,chainEventPresent:true},matterId:'matter',scope:['release_records_to_third_party'],
      recipient:{kind:'third_party',name:'Synthetic agency',address:'test@agency.invalid'},grantedAt:EARLIER,expiresAt:null,revoked:s.consent===2}],
    redaction:{findings:[],reviews:s.redaction?[{id:'review',recordHash:'3'.repeat(64),integrity:{recordHashValid:true,chainEventPresent:true},
      actionId:'action',actionRevision:1,payloadHash:'a'.repeat(64),reviewerId:'reviewer_B',reviewerActive:true,reviewerRoles:['reviewer'],
      decision:'cleared',acknowledgedFingerprints:[],createdAt:EARLIER}]:[]},
    execution:{executionId:phase==='execute'?null:'execution',status:phase==='execute'?null:'pending_dispatch'}
  };
}
function decision(s,phase){return decide(snapshot(s,phase),policy);}
function key(s){return JSON.stringify(s);}
function move(s,op) {
  const n={...s};
  switch(op){
    case 'approve_A': if(n.a!==0)return null; n.a=1;break;
    case 'approve_B': if(n.b!==0)return null; n.b=1;break;
    case 'revoke_A': if(n.a!==1)return null; n.a=2;break;
    case 'revoke_B': if(n.b!==1)return null; n.b=2;break;
    case 'reject_C': if(n.reject!==0)return null; n.reject=1;break;
    case 'withdraw_rejection_C': if(n.reject!==1)return null; n.reject=2;break;
    case 'consent': if(n.consent!==0)return null; n.consent=1;break;
    case 'withdraw_consent': if(n.consent!==1)return null; n.consent=2;break;
    case 'clear_redaction': if(n.redaction)return null; n.redaction=true;break;
    case 'disable_policy': if(!n.policy)return null; n.policy=false;break;
    case 'execute': {
      if(n.executed)return null;
      const result=decision(n,'execute');
      if(result.decision!=='PERMIT')return null;
      n.executed=true;
      n.executePermit=true;
      n.approvalsAtExecute=Number(n.a===1)+Number(n.b===1);
      n.rejectionAtExecute=n.reject===1;
      break;
    }
    case 'dispatch': {
      if(!n.executed || n.outcome!==null)return null;
      const result=decision(n,'dispatch');
      n.dispatchPermit=result.decision==='PERMIT';
      n.consentAtDispatch=n.consent===1;
      n.outcome=n.dispatchPermit?'delivered':'halted';
      break;
    }
    default:throw new Error(`unexpected transition ${op}`);
  }
  return n;
}
function invariant(s){
  assert.ok(!s.executed || s.executePermit,'execution without execution PERMIT');
  assert.ok(!s.executed || s.approvalsAtExecute>=2,'two distinct approvers were not present at execution');
  assert.ok(!s.executed || !s.rejectionAtExecute,'execution despite an active rejection');
  assert.ok(s.outcome===null || s.executed,'dispatch without execution');
  assert.ok(s.outcome!=='delivered' || s.dispatchPermit,'delivery without dispatch PERMIT');
  assert.ok(s.outcome!=='delivered' || s.consentAtDispatch,'withdrawal before dispatch did not stop delivery');
  assert.ok(s.outcome!=='delivered' || s.consent===1 || s.consent===2,'delivery without consent record');
  if(s.a+s.b===2 && s.a===1 && s.b===1 && s.reject===1) {
    assert.equal(decision(s,'execute').decision,'DENY','active rejection did not block execution');
  }
}
const queue=[{state:initial,path:[]}], seen=new Set([key(initial)]);
let edges=0, executions=0, deliveries=0, halted=0, maxDepth=0;
for(let i=0;i<queue.length;i++){
  const {state,path}=queue[i];
  try{invariant(state);}catch(error){throw new Error(`${error.message}\nTrace: ${path.join(' -> ')}`);}
  maxDepth=Math.max(maxDepth,path.length);
  if(state.executed)executions++;
  if(state.outcome==='delivered')deliveries++;
  if(state.outcome==='halted')halted++;
  for(const op of actions){
    const next=move(state,op);
    if(next===null)continue;
    edges++;
    const k=key(next);
    if(!seen.has(k)){seen.add(k);queue.push({state:next,path:[...path,op]});}
  }
}
// Explicit adversarial duplicate check: two approval records from ONE identity must never count as two.
const duplicate={...initial,a:1,b:1,consent:1,redaction:true};
const forgedSnapshot=snapshot(duplicate,'execute');
forgedSnapshot.approvals[1].reviewerId=forgedSnapshot.approvals[0].reviewerId;
assert.equal(decide(forgedSnapshot,policy).decision,'DENY','duplicate identity satisfied two-person rule');
// Direct negative controls: gate must deny withdrawn consent and active rejection even with two approvers.
assert.equal(decision({...duplicate,consent:2},'execute').decision,'DENY','withdrawn consent bypass');
assert.equal(decision({...duplicate,reject:1},'execute').decision,'DENY','rejection bypass');
const result={tool:'scripts/model-check-gate.mjs',status:'PASS',boundedModel:true,scope:'one matter, one release, 3 reviewer identities, max 12 transitions, finite action statuses, no time progression',
  states:seen.size,edges,executedStates:executions,deliveredStates:deliveries,haltedStates:halted,maxDepth,
  properties:['execute PERMIT','dispatch PERMIT','consent withdrawal before dispatch','at-most-once execution','active rejection block','distinct reviewers'],
  limitations:['not a database concurrency proof','not a stateful API test','not a TLA+ specification','does not establish identity authenticity']};
if(process.argv[2]==='--out') {const out=process.argv[3];if(!out)throw new Error('--out requires a path');writeFileSync(out,JSON.stringify(result,null,2)+'\n');}
console.log(JSON.stringify(result,null,2));
