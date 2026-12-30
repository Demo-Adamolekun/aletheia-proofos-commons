---- MODULE KeyRotationBroken ----
(***************************************************************************)
(* DELIBERATELY BROKEN variant: adds BadSignWithRevoked -- a revoked key
   signs again. This variant MUST fail TLC on K3; if it passes, K3 is
   vacuous and the KeyRotation results may not be cited. *)
(* Key-service rotation / revocation lifecycle -- raw TLA+ (not PlusCal), *)
(* following the GovernedExecution spec's recorded pattern.               *)
(*                                                                         *)
(* This is the spec whose absence was recorded as a deliberate deferral   *)
(* in docs/formal-verification/TLA_GOVERNED_EXECUTION.md (PR #264):       *)
(* "Key rotation is deferred, deliberately... Modelling it credibly       *)
(* needs its own spec with the signing relation represented." This spec   *)
(* is that separate spec. The signing relation IS represented:            *)
(* `listSigner` records WHICH key signed the current revocation list,     *)
(* and `signings` / `signingsAtRetirement` / `signingsAtRevocation`       *)
(* record the signing history the invariants quantify over.               *)
(*                                                                         *)
(* Grounding in the implementation (names are the code's, not invented):  *)
(*  - src/server/crypto/key-service.ts                                    *)
(*      startKeyService: one initial key is active; signList() publishes  *)
(*        an initial empty revocation list signed by the CURRENT active   *)
(*        key ("never by a revoked one").                                 *)
(*      rotateInternal: generates a fresh key pair on the token, retires  *)
(*        the old active key (status "retired", validUntil = now), makes  *)
(*        the fresh key active, and re-signs the revocation list with     *)
(*        the new active key.                                             *)
(*      POST /sign: refuses unless the named key IS the active key        *)
(*        (KEY_REVOKED for revoked, KEY_NOT_ACTIVE for any non-active      *)
(*        key, including retired). Only the active key ever signs --      *)
(*        for message signing and for the revocation list alike.          *)
(*      POST /revoke: refuses an already-revoked key (ALREADY_REVOKED);   *)
(*        if the key being revoked is the active key, the service         *)
(*        ROTATES FIRST, then revokes the old key, appends exactly one    *)
(*        entry to the revocation entries, and re-signs the list with     *)
(*        the (new) current active key. Revoking a retired key appends    *)
(*        its entry and re-signs with the standing active key.            *)
(*      /export (any path under it): 403 KEY_EXPORT_REFUSED, always.      *)
(*        No action in this spec exports key material: the property is    *)
(*        structural, stated as K5 and discussed in the companion doc.    *)
(*  - src/server/crypto/revocation.ts                                     *)
(*      A revocation list signed by an unknown or REVOKED key is ignored  *)
(*      AND reported as an error by verifiers -- a bad list must not      *)
(*      silently downgrade to "no revocations". K2 is the service-side    *)
(*      half of that rule: the list the service publishes is always       *)
(*      signed by its current active (hence non-revoked) key.             *)
(*      Revocation applies to every signature the key ever made; that is  *)
(*      a verifier-side reading rule, not a lifecycle transition, and is  *)
(*      NOT modelled here (recorded in the companion doc's limitations).  *)
(*                                                                         *)
(* Finite pool: the code generates a fresh key pair per rotation with no  *)
(* stated bound. The model bounds the key pool to the constant `Keys`     *)
(* (3 in the checked configuration): when the pool is exhausted, Rotate   *)
(* and RevokeActive are disabled. That is a modelling bound, not a code   *)
(* property, and every claim carries it.                                  *)
(*                                                                         *)
(* Principle: "Intelligence may recommend. Human authority must           *)
(* authorize. Proof must survive."                                        *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets, TLC

CONSTANTS
    Keys,        \* finite pool of key identifiers (modelling bound, above)
    MaxSignings  \* bound on modelled signatures per key (finite model)

ASSUME Keys # {} /\ MaxSignings \in Nat

Statuses == {"unused", "active", "retired", "revoked"}

VARIABLES
    status,               \* status[k]: lifecycle state of key k
    activeKey,            \* the single key the service will sign with
    listEntries,          \* sequence of revoked key ids, in revocation order
    listSigner,           \* key that signed the CURRENT revocation list
    signings,             \* signings[k]: modelled signatures made by k
    signingsAtRetirement, \* signings[k] frozen when k retired (-1 before)
    signingsAtRevocation  \* signings[k] frozen when k revoked (-1 before)

vars == << status, activeKey, listEntries, listSigner,
           signings, signingsAtRetirement, signingsAtRevocation >>

TypeOK ==
    /\ status \in [Keys -> Statuses]
    /\ activeKey \in Keys
    /\ listEntries \in Seq(Keys)
    /\ listSigner \in Keys
    /\ signings \in [Keys -> Nat]
    /\ signingsAtRetirement \in [Keys -> Int]
    /\ signingsAtRevocation \in [Keys -> Int]

InitKey == CHOOSE k \in Keys : TRUE

Init ==
    /\ status = [k \in Keys |-> IF k = InitKey THEN "active" ELSE "unused"]
    /\ activeKey = InitKey
    /\ listEntries = << >>
    /\ listSigner = InitKey   \* the initial empty list is signed at startup
    /\ signings = [k \in Keys |-> 0]
    /\ signingsAtRetirement = [k \in Keys |-> -1]
    /\ signingsAtRevocation = [k \in Keys |-> -1]

(* --- transitions, one per service behaviour ---------------------------- *)

(* POST /sign with the active key: the only signing transition. *)
Sign ==
    /\ signings[activeKey] < MaxSignings
    /\ signings' = [signings EXCEPT ![activeKey] = @ + 1]
    /\ UNCHANGED << status, activeKey, listEntries, listSigner,
                    signingsAtRetirement, signingsAtRevocation >>

(* rotateInternal: retire the active key, activate a fresh (unused) key, *)
(* re-sign the (unchanged) revocation list with the new active key.      *)
Rotate ==
    \E fresh \in Keys :
        /\ status[fresh] = "unused"
        /\ status' = [status EXCEPT ![activeKey] = "retired",
                                    ![fresh] = "active"]
        /\ signingsAtRetirement' =
             [signingsAtRetirement EXCEPT ![activeKey] = signings[activeKey]]
        /\ activeKey' = fresh
        /\ listSigner' = fresh
        /\ UNCHANGED << listEntries, signings, signingsAtRevocation >>

(* POST /revoke of a RETIRED key: append exactly one entry, re-sign the  *)
(* list with the standing active key.                                    *)
RevokeRetired ==
    \E k \in Keys :
        /\ status[k] = "retired"
        /\ status' = [status EXCEPT ![k] = "revoked"]
        /\ listEntries' = Append(listEntries, k)
        /\ signingsAtRevocation' =
             [signingsAtRevocation EXCEPT ![k] = signings[k]]
        /\ listSigner' = activeKey
        /\ UNCHANGED << activeKey, signings, signingsAtRetirement >>

(* POST /revoke of the ACTIVE key: the service rotates FIRST (retire the *)
(* old key, activate a fresh one, list re-signed by the fresh key), then *)
(* revokes the old key and appends its entry, the list ending signed by  *)
(* the new active key. Modelled as one atomic step because the service   *)
(* performs it inside a single request; no intermediate state is ever    *)
(* observable by a caller.                                               *)
RevokeActive ==
    \E fresh \in Keys :
        /\ status[fresh] = "unused"
        /\ status' = [status EXCEPT ![activeKey] = "revoked",
                                    ![fresh] = "active"]
        /\ signingsAtRetirement' =
             [signingsAtRetirement EXCEPT ![activeKey] = signings[activeKey]]
        /\ signingsAtRevocation' =
             [signingsAtRevocation EXCEPT ![activeKey] = signings[activeKey]]
        /\ listEntries' = Append(listEntries, activeKey)
        /\ activeKey' = fresh
        /\ listSigner' = fresh
        /\ UNCHANGED signings

BadSignWithRevoked ==
    \E k \in Keys :
        /\ status[k] = "revoked"
        /\ signings[k] < MaxSignings
        /\ signings' = [signings EXCEPT ![k] = @ + 1]
        /\ UNCHANGED << status, activeKey, listEntries, listSigner,
                        signingsAtRetirement, signingsAtRevocation >>

Next ==
    \/ Sign
    \/ Rotate
    \/ RevokeRetired
    \/ RevokeActive
    \/ BadSignWithRevoked

Spec == Init /\ [][Next]_vars

(* --- invariants -------------------------------------------------------- *)

(* K1: exactly one active key exists, and it is `activeKey`. *)
K1_ExactlyOneActiveKey ==
    /\ status[activeKey] = "active"
    /\ \A k \in Keys : status[k] = "active" => k = activeKey

(* K2: the published revocation list is signed by the current active key *)
(* -- a live key, never a retired or revoked one.                        *)
K2_ListSignedByCurrentActiveKey ==
    /\ listSigner = activeKey
    /\ status[listSigner] = "active"

(* K3: a revoked key makes no further signatures. Its signing count is   *)
(* frozen at the value recorded when it was revoked.                     *)
K3_RevokedKeyNeverSignsAgain ==
    \A k \in Keys :
        status[k] = "revoked" => signings[k] = signingsAtRevocation[k]

(* K4 (state part): the revocation list names exactly the revoked keys,  *)
(* each exactly once. The growth part is the temporal property below.    *)
K4_ListNamesExactlyTheRevokedKeys ==
    /\ Len(listEntries) = Cardinality({k \in Keys : status[k] = "revoked"})
    /\ \A k \in Keys :
         status[k] = "revoked" =>
           \E i \in 1..Len(listEntries) : listEntries[i] = k
    /\ \A i, j \in 1..Len(listEntries) :
         i # j => listEntries[i] # listEntries[j]

(* K4 (temporal part): the entries only grow by append; no step rewrites *)
(* or removes an entry.                                                  *)
ListAppendOnly ==
    [][ Len(listEntries') >= Len(listEntries)
        /\ \A i \in 1..Len(listEntries) : listEntries'[i] = listEntries[i] ]_vars

(* K6: a retired key makes no further signatures (the service refuses    *)
(* KEY_NOT_ACTIVE); its count is frozen at retirement.                   *)
K6_RetiredKeyNeverSignsAgain ==
    \A k \in Keys :
        status[k] \in {"retired", "revoked"} =>
          signings[k] = signingsAtRetirement[k]

(* K5 is structural, not an invariant over these variables: the spec     *)
(* contains no export transition, mirroring the service's unconditional  *)
(* KEY_EXPORT_REFUSED. See the companion document.                       *)

(* Finite-model bound (documented in the .cfg, as in GovernedExecution): *)
(* caps total modelled signatures so the state space stays finite and    *)
(* small; it excludes only behaviours needing more signatures than the   *)
(* bound, never a rotation or revocation path.                           *)
SigningsBound == \A k \in Keys : signings[k] <= MaxSignings

====
