---- MODULE GovernedExecutionBroken ----
(***************************************************************************)
(* Deliberately broken variant -- NOT the protocol.                      *)
(*                                                                       *)
(* Adds BadExecute: an executor executes an action straight from       *)
(* "requested", with no recorded human authorization. This variant      *)
(* exists to prove the invariants are load-bearing, not vacuous: a TLC   *)
(* run of this module MUST fail I1 (and I4's supporting conditions),     *)
(* and that failing run is reported alongside the passing run in        *)
(* TLC_RESULTS.md. If this variant ever passes, the invariants -- not   *)
(* this variant -- are what is broken, and neither run may be cited.    *)
(***************************************************************************)
EXTENDS GovernedExecution

BadExecute(a) ==
    /\ state[a] = "requested"
    /\ state' = [state EXCEPT ![a] = "executed"]
    /\ executions' = [executions EXCEPT ![a] = 1]
    /\ chain' = Append(chain, Entry("executed", a, "executor"))
    /\ UNCHANGED <<proposer, authorizer, intentVersion, authIntent, redispatches>>

BrokenNext == Next \/ (\E a \in Actions : BadExecute(a))

BrokenSpec == Init /\ [][BrokenNext]_vars

====
