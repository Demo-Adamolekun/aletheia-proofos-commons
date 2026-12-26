---- MODULE GovernedExecution ----
(***************************************************************************)
(* Governed Execution authorization protocol -- raw TLA+ (not PlusCal).  *)
(* Choice recorded: raw TLA+, single spec. The protocol's shape is       *)
(* independent interleaving actors (proposer, human authorizer,          *)
(* executor) acting on distinct orders, which raw TLA+ expresses         *)
(* directly; a PlusCal sequential algorithm would impose an artificial   *)
(* single-threaded order.                                                *)
(*                                                                       *)
(* Grounding in the implementation (names are the code's, not invented): *)
(*  - src/server/domain/governed-execution.ts                            *)
(*      EXECUTION_STATES = requested, authorized, executed, refused,     *)
(*        failed, withdrawn   (terminal: executed, refused, failed,      *)
(*        withdrawn)                                                     *)
(*      EXECUTION_ACTION_KINDS = apply_node_version,                     *)
(*        record_execution_outcome  (abstracted here as the action id)   *)
(*      authorize: only from requested; authorizer must not be the       *)
(*        requester (EXECUTION_SELF_AUTHORIZATION); the authorization    *)
(*        seals (version, intentHash).                                   *)
(*      amend: from requested|authorized, lands at requested, carries    *)
(*        NO authorization (no-substitution rule).                       *)
(*      dispatch (dispatchExecutionOrder): gate 1 state must be          *)
(*        authorized else refused (EXECUTION_NOT_AUTHORIZED); gate 2     *)
(*        authorization must bind this version and this intentHash else  *)
(*        refused (EXECUTION_AUTHORIZATION_STALE); re-dispatch of an     *)
(*        executed order returns the recorded receipt with               *)
(*        idempotentReplay: true and does not act again.                 *)
(*      (Dispatch gates 3-6 -- bound resolution closed/hash-verified,    *)
(*       bound evaluation hash-verified, matter scope, self-authorization*)
(*       re-check -- are data/hash checks on a single order; gates 1, 2  *)
(*       and 6 are the protocol properties modelled here. See the        *)
(*       limitations section of docs/formal-verification/                *)
(*       TLA_GOVERNED_EXECUTION.md.)                                     *)
(*  - src/server/proofspine/authorization.ts                             *)
(*      AUTHORIZATION_TRANSITIONS includes evaluation_pending -> denied, *)
(*      denied is terminal, and there is NO edge from any unauthorized   *)
(*      state (draft, evidence_pending, evaluation_pending, denied,      *)
(*      failed, revoked) to executing/executed. Deny below is that       *)
(*      terminal denial, applied at the requested stage.                 *)
(*  - Proof chain: the order's version lineage is append-only in the     *)
(*    code (one row per version, supersession lineage, recordHash seal,  *)
(*    append-only DB triggers in migrations/001_initial.sql for the      *)
(*    evidence/ledger tables, and the RFC 9162-style Merkle log in       *)
(*    core/merkle-log.js). Here `chain` abstracts that record: every     *)
(*    lifecycle step appends exactly one entry; no step rewrites it.     *)
(*                                                                       *)
(* Principle: "Intelligence may recommend. Human authority must          *)
(* authorize. Proof must survive."                                       *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets, TLC

CONSTANTS
    Requesters,     \* proposer actors (code: the order's requester / createdBy)
    Authorizers,    \* human authorizer actors; a DISTINCT set from Requesters
    Actions,        \* action (execution-order) identifiers
    MaxIntentVersion \* bound on intent amendments per action (finite model)

ASSUME Requesters # {} /\ Authorizers # {} /\ Actions # {}
ASSUME Requesters \cap Authorizers = {}   \* distinct human authorizer: no symmetry
                                          \* reduction is used on humans (see .cfg),
                                          \* so I1 cannot hold vacuously by symmetry
ASSUME MaxIntentVersion \in Nat

None == "none"   \* sentinel: no recorded proposer / authorizer

States == {"unproposed", "requested", "authorized", "denied",
           "executed", "refused", "failed", "withdrawn"}
  \* "unproposed" is the pre-request absence of an order; all other values
  \* are code names (governed-execution.ts EXECUTION_STATES, plus "denied"
  \* from authorization.ts). Terminal in the code: executed, refused,
  \* failed, withdrawn; denied is terminal in authorization.ts.

EntryKinds == {"proposed", "authorized", "denied", "amended",
               "executed", "refused", "failed", "withdrawn"}

VARIABLES
    state,        \* state[a]        : lifecycle state of action a
    proposer,     \* proposer[a]     : Requesters \cup {None}
    authorizer,   \* authorizer[a]   : Authorizers \cup {None}
    intentVersion,\* intentVersion[a]: version of the intent (code: order version /
                  \*                intentHash binding; amendment bumps it)
    authIntent,   \* authIntent[a]   : intent version the authorization seals, or -1
    executions,   \* executions[a]   : number of real executions of a (0 or 1)
    redispatches, \* redispatches[a] : idempotent re-dispatches (return receipt, act not repeated)
    chain         \* chain           : proof chain, a sequence of entries, append-only

vars == <<state, proposer, authorizer, intentVersion, authIntent,
          executions, redispatches, chain>>

Entry(kind, a, actor) == [kind |-> kind, action |-> a, actor |-> actor]

Init ==
    /\ state = [a \in Actions |-> "unproposed"]
    /\ proposer = [a \in Actions |-> None]
    /\ authorizer = [a \in Actions |-> None]
    /\ intentVersion = [a \in Actions |-> 0]
    /\ authIntent = [a \in Actions |-> -1]
    /\ executions = [a \in Actions |-> 0]
    /\ redispatches = [a \in Actions |-> 0]
    /\ chain = <<>>

(***************************************************************************)
(* Actions (transitions), named from the code.                           *)
(***************************************************************************)

\* requestExecutionOrder: a proposer requests an order. Lands at requested.
Propose(p, a) ==
    /\ state[a] = "unproposed"
    /\ state' = [state EXCEPT ![a] = "requested"]
    /\ proposer' = [proposer EXCEPT ![a] = p]
    /\ chain' = Append(chain, Entry("proposed", a, p))
    /\ UNCHANGED <<authorizer, intentVersion, authIntent, executions, redispatches>>

\* authorizeOrder: only from requested; authorizer is a human from the
\* distinct Authorizers set (code: decidedBy # requester, enforced again
\* at dispatch); seals the current (version, intentHash) = intentVersion.
Authorize(h, a) ==
    /\ state[a] = "requested"
    /\ state' = [state EXCEPT ![a] = "authorized"]
    /\ authorizer' = [authorizer EXCEPT ![a] = h]
    /\ authIntent' = [authIntent EXCEPT ![a] = intentVersion[a]]
    /\ chain' = Append(chain, Entry("authorized", a, h))
    /\ UNCHANGED <<proposer, intentVersion, executions, redispatches>>

\* Denial: authorization.ts evaluation_pending -> denied (terminal).
\* A denied action has no successor state at all in either state machine.
Deny(h, a) ==
    /\ state[a] = "requested"
    /\ state' = [state EXCEPT ![a] = "denied"]
    /\ chain' = Append(chain, Entry("denied", a, h))
    /\ UNCHANGED <<proposer, authorizer, intentVersion, authIntent,
                   executions, redispatches>>

\* amendOrderIntent: from requested|authorized; lands at requested, bumps
\* the intent version, and carries NO authorization (no-substitution).
Amend(p, a) ==
    /\ state[a] \in {"requested", "authorized"}
    /\ proposer[a] = p
    /\ intentVersion[a] < MaxIntentVersion
    /\ state' = [state EXCEPT ![a] = "requested"]
    /\ intentVersion' = [intentVersion EXCEPT ![a] = intentVersion[a] + 1]
    /\ authorizer' = [authorizer EXCEPT ![a] = None]
    /\ authIntent' = [authIntent EXCEPT ![a] = -1]
    /\ chain' = Append(chain, Entry("amended", a, p))
    /\ UNCHANGED <<proposer, executions, redispatches>>

\* withdrawOrder: from requested|authorized; terminal.
Withdraw(p, a) ==
    /\ state[a] \in {"requested", "authorized"}
    /\ proposer[a] = p
    /\ state' = [state EXCEPT ![a] = "withdrawn"]
    /\ chain' = Append(chain, Entry("withdrawn", a, p))
    /\ UNCHANGED <<proposer, authorizer, intentVersion, authIntent, executions, redispatches>>

\* dispatchExecutionOrder, success path. Gates 1+2+6 as preconditions:
\* state is authorized, the sealed authorization binds THIS intent
\* version, and the authorizer is recorded (hence, Authorizers being
\* disjoint from Requesters, is not the proposer).
Execute(a) ==
    /\ state[a] = "authorized"
    /\ authorizer[a] \in Authorizers
    /\ authIntent[a] = intentVersion[a]
    /\ executions[a] = 0
    /\ state' = [state EXCEPT ![a] = "executed"]
    /\ executions' = [executions EXCEPT ![a] = executions[a] + 1]
    /\ chain' = Append(chain, Entry("executed", a, "executor"))
    /\ UNCHANGED <<proposer, authorizer, intentVersion, authIntent, redispatches>>

\* dispatchExecutionOrder, gate-1 refusal: dispatch attempted from
\* requested writes the refused version (EXECUTION_NOT_AUTHORIZED) and
\* changes no institutional state. Terminal.
RefuseDispatch(a) ==
    /\ state[a] = "requested"
    /\ state' = [state EXCEPT ![a] = "refused"]
    /\ chain' = Append(chain, Entry("refused", a, "executor"))
    /\ UNCHANGED <<proposer, authorizer, intentVersion, authIntent,
                   executions, redispatches>>

\* failDispatch: gate passed, connector could not complete. Terminal,
\* no receipt, no execution counted as performed.
Fail(a) ==
    /\ state[a] = "authorized"
    /\ authIntent[a] = intentVersion[a]
    /\ state' = [state EXCEPT ![a] = "failed"]
    /\ chain' = Append(chain, Entry("failed", a, "executor"))
    /\ UNCHANGED <<proposer, authorizer, intentVersion, authIntent,
                   executions, redispatches>>

\* Re-dispatch of an executed order: returns the recorded receipt with
\* idempotentReplay: true; does NOT act again and appends no execution.
IdempotentRedispatch(a) ==
    /\ state[a] = "executed"
    /\ redispatches[a] < 1  \* finite-model bound: at most one modelled re-dispatch
    /\ redispatches' = [redispatches EXCEPT ![a] = redispatches[a] + 1]
    /\ UNCHANGED <<state, proposer, authorizer, intentVersion, authIntent,
                   executions, chain>>

Next ==
    \/ \E p \in Requesters, a \in Actions : Propose(p, a)
    \/ \E h \in Authorizers, a \in Actions : Authorize(h, a) \/ Deny(h, a)
    \/ \E p \in Requesters, a \in Actions : Amend(p, a) \/ Withdraw(p, a)
    \/ \E a \in Actions :
         Execute(a) \/ RefuseDispatch(a) \/ Fail(a) \/ IdempotentRedispatch(a)

Spec == Init /\ [][Next]_vars

(***************************************************************************)
(* Invariants I1-I4 (plus supporting invariants).                        *)
(***************************************************************************)

TypeOK ==
    /\ state \in [Actions -> States]
    /\ proposer \in [Actions -> Requesters \cup {None}]
    /\ authorizer \in [Actions -> Authorizers \cup {None}]
    /\ intentVersion \in [Actions -> 0..MaxIntentVersion]
    /\ authIntent \in [Actions -> -1..MaxIntentVersion]
    /\ executions \in [Actions -> 0..1]
    /\ redispatches \in [Actions -> Nat]
    /\ chain \in Seq([kind: EntryKinds, action: Actions,
                      actor: Requesters \cup Authorizers \cup {"executor"}])

\* Helper: an entry of a given kind for a exists in the proof chain.
HasEntry(kind, a) == \E i \in 1..Len(chain) :
                        chain[i].kind = kind /\ chain[i].action = a
CountEntries(kind, a) == Cardinality({i \in 1..Len(chain) :
                        chain[i].kind = kind /\ chain[i].action = a})

\* I1: No execution without a prior recorded human authorization for
\* that exact action: an executed action has an "authorized" entry by a
\* human authorizer earlier in the chain than its "executed" entry, the
\* recorded authorization still seals the current intent version, and
\* the authorizer is not the proposer.
I1_NoExecutionWithoutPriorAuthorization ==
    \A a \in Actions :
        state[a] = "executed" =>
            /\ authorizer[a] \in Authorizers
            /\ authorizer[a] # proposer[a]
            /\ authIntent[a] = intentVersion[a]
            /\ executions[a] = 1
            /\ \E i, j \in 1..Len(chain) :
                   i < j
                   /\ chain[i].kind = "authorized" /\ chain[i].action = a
                   /\ chain[i].actor = authorizer[a]
                   /\ chain[j].kind = "executed" /\ chain[j].action = a

\* I2 (state part): the chain is well-formed -- every entry records a
\* lifecycle step of its action, and an executed entry exists only for
\* an action that has executed. The growth part is the temporal
\* property AppendOnly below (checked as PROPERTY).
I2_ChainWellFormed ==
    \A i \in 1..Len(chain) :
        /\ chain[i].action \in Actions
        /\ chain[i].kind \in EntryKinds
        /\ (chain[i].kind = "executed" => executions[chain[i].action] = 1)

\* I2 (temporal part): the proof chain is append-only -- in every step
\* the old chain is a prefix of the new chain; entries are never
\* modified or removed, the sequence only grows by append (or is
\* unchanged, for idempotent re-dispatch).
AppendOnly ==
    [][ Len(chain') >= Len(chain)
        /\ \A i \in 1..Len(chain) : chain'[i] = chain[i] ]_vars

\* I3: An authorization is consumed by at most one execution (no
\* replay): at most one execution and at most one "executed" chain
\* entry per action, however many re-dispatches occur.
I3_AuthorizationConsumedAtMostOnce ==
    \A a \in Actions :
        /\ executions[a] <= 1
        /\ CountEntries("executed", a) <= 1
        /\ CountEntries("authorized", a) <= 1 + MaxIntentVersion

\* I4: A denied or unproposed action never executes (also: requested,
\* refused, withdrawn, failed actions have not executed).
I4_DeniedOrUnproposedNeverExecutes ==
    \A a \in Actions :
        state[a] \in {"denied", "unproposed", "requested", "refused",
                      "withdrawn", "failed", "authorized"} =>
            /\ executions[a] = 0
            /\ ~ HasEntry("executed", a)

\* Supporting: no self-authorization, ever.
NoSelfAuthorization ==
    \A a \in Actions :
        authorizer[a] \in Authorizers => authorizer[a] # proposer[a]

\* Supporting: a standing authorization binds the exact current intent.
AuthorizationBindsExactIntent ==
    \A a \in Actions :
        state[a] \in {"authorized", "executed"} =>
            /\ authorizer[a] \in Authorizers
            /\ authIntent[a] = intentVersion[a]

\* Supporting: terminal states in the code admit no operation; in this
\* model that is structural (no transition above is enabled from
\* denied/refused/failed/withdrawn, and executed admits only
\* IdempotentRedispatch, which changes no lifecycle state).

\* Finite-model bound (research decision): the proof chain is bounded
\* via a documented CONSTRAINT in the .cfg, not by changing the spec.
ChainBound == Len(chain) <= 4

====
