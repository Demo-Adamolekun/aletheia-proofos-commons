// SPDX-License-Identifier: MPL-2.0
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// RFC-074 LP-2 — producing-path packet writes, pilot scope.
//
// Rollout step 1 scope, as landed: packets are written for the
// advisory-and-draft output stream of a matter — specifically for
// actions (draft outputs), in the same transaction as the action's
// own write, following the RFC-067 snapshot precedent. The chain is
// per action (the artifact): creation writes the first packet
// (stage intake, carrying the advisory lineage of the recommendation
// the action was drafted from, where one exists), each revision
// writes a draft-stage packet, and submission writes a review-stage
// packet. A recommendation that never becomes an action gets no
// packet in this pilot scope, and no other producing path writes
// packets yet — both are named limitations of the pilot scope, not
// silent gaps. Sites that cannot write transactionally are left
// out, never written retrospectively without the marking.

import type { TxStore } from "../db/store.js";
import { newId } from "../util.js";
import { toPacketHashRef, type LineagePacket, type LineageStage } from "./lineage-packet.js";
import { lineageChainStateInTx, recordLineagePacketInTx } from "./lineage-packet-store.js";

export interface ActionPacketArgs {
  tenantId: string;
  matterId: string;
  actionId: string;
  stage: LineageStage;
  /** The action's revision number, carried as the artifact version. */
  artifactVersion: number;
  now: string;
  /** Bare hex hash of the output (the action's payload hash). */
  outputHashHex: string;
  /** Bare hex hashes of the inputs as consumed. */
  sourceHashHexes: string[];
  /** RFC-067 snapshot hash (bare hex) of the source recommendation, if any. */
  snapshotHashHex: string | null;
  configurationRef: string;
  recommendationRef: string | null;
  draftRevisionRefs: string[];
  decisionRef: string | null;
  /** The matter event-sequence number this formation step appended. */
  eventSeq: number;
}

/** Append the next packet for an action artifact, inside the caller's
 * transaction. The previous-packet hash and the chain position are
 * read from the current chain inside the same transaction, so the
 * write either lands exactly on the head or the whole output write
 * rolls back with it. */
export async function appendActionLineagePacket(tx: TxStore, args: ActionPacketArgs): Promise<LineagePacket> {
  const state = await lineageChainStateInTx(tx, args.tenantId, args.actionId);
  if (state.count === 0 && args.stage !== "intake") {
    // The action predates packet writing (created before LP-2, or by
    // a path outside the pilot scope). The chain must still start
    // with an intake packet, and a packet assembled after the fact
    // must carry the retrospective marking (RFC-074): write the
    // chain's start as an explicitly retrospective intake packet
    // over the action's current state, then the caller's packet on
    // top of it. Never silently backdate a formation-time record.
    await recordLineagePacketInTx(tx, args.tenantId, {
      packetId: newId("packet"),
      tenantId: args.tenantId,
      matterId: args.matterId,
      artifactRef: args.actionId,
      artifactVersion: args.artifactVersion,
      stage: "intake",
      correlationId: newId("corr"),
      inputLineage: {
        sourceHashes: args.sourceHashHexes.map(toPacketHashRef),
        snapshotHash: args.snapshotHashHex ? toPacketHashRef(args.snapshotHashHex) : null,
        configurationRef: "retrospective chain start: this action predates Lineage Packet writing (LP-2 pilot scope)",
      },
      advisoryLineage: { recommendationRef: args.recommendationRef, traceHash: null, debatePackageHash: null, stressTestRef: null },
      humanLineage: { draftRevisionRefs: args.draftRevisionRefs, decisionRef: null },
      outputHash: toPacketHashRef(args.outputHashHex),
      eventSpan: { fromSeq: args.eventSeq, toSeq: args.eventSeq },
      previousPacketHash: null,
      retrospective: true,
      writerKind: "service",
      createdAt: args.now,
    });
  }
  const fresh = await lineageChainStateInTx(tx, args.tenantId, args.actionId);
  return recordLineagePacketInTx(tx, args.tenantId, {
    packetId: newId("packet"),
    tenantId: args.tenantId,
    matterId: args.matterId,
    artifactRef: args.actionId,
    artifactVersion: args.artifactVersion,
    stage: args.stage,
    correlationId: newId("corr"),
    inputLineage: {
      sourceHashes: args.sourceHashHexes.map(toPacketHashRef),
      snapshotHash: args.snapshotHashHex ? toPacketHashRef(args.snapshotHashHex) : null,
      configurationRef: args.configurationRef,
    },
    advisoryLineage: {
      recommendationRef: args.recommendationRef,
      traceHash: null,
      debatePackageHash: null,
      stressTestRef: null,
    },
    humanLineage: {
      draftRevisionRefs: args.draftRevisionRefs,
      decisionRef: args.decisionRef,
    },
    outputHash: toPacketHashRef(args.outputHashHex),
    eventSpan: { fromSeq: args.eventSeq, toSeq: args.eventSeq },
    previousPacketHash: fresh.headHash,
    retrospective: false,
    writerKind: "service",
    createdAt: args.now,
  });
}

/** The canonical reference for one action revision, as cited in a
 * packet's human lineage: `<actionId>@<revision>`. Resolved by the
 * packet read routes against action_revisions. */
export function actionRevisionRef(actionId: string, revision: number): string {
  return `${actionId}@${revision}`;
}
