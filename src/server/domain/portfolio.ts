// Cross-matter portfolio operations board (A7, corpus mining 2026-12-02).
//
// A READ MODEL across every matter the requesting user may see: operational
// state, counts and ages only — open blocking items, gate state, deadline
// pressure expressed as the age of the oldest open item, and the
// redaction / approval / consent queues. There is deliberately no composite
// score and no per-matter "health index": that is the quarantined pattern
// wearing a dashboard (M0). The board is the per-matter readiness checklist
// (readiness.ts) aggregated, so the two views can never disagree about what
// blocks a release.

import type { AppContext } from "../context.js";
import { listMattersForAsync } from "./matters.js";
import { getMatterReadinessAsync, type ActionReadiness } from "./readiness.js";

export interface PortfolioQueueItem {
  matterId: string;
  matterReference: string;
  actionId: string;
  actionTitle: string;
  actionType: string;
  actionStatus: string;
  ageDays: number;
  detail: Record<string, unknown>;
}

export interface PortfolioMatterRow {
  id: string;
  reference: string;
  title: string;
  status: string;
  openActions: number;
  deliveredActions: number;
  blockingItems: number;
  oldestOpenActionAgeDays: number | null;
}

export interface PortfolioBoard {
  generatedAt: string;
  totals: {
    mattersOpen: number;
    mattersClosed: number;
    actionsByStatus: Record<string, number>;
  };
  counts: Record<string, number>;
  queues: {
    awaitingSubmission: PortfolioQueueItem[];
    awaitingApproval: PortfolioQueueItem[];
    awaitingRedactionReview: PortfolioQueueItem[];
    awaitingConsent: PortfolioQueueItem[];
    blockedByFindings: PortfolioQueueItem[];
    readyToRelease: PortfolioQueueItem[];
  };
  matters: PortfolioMatterRow[];
}

const DAY_MS = 86_400_000;

function ageDays(nowMs: number, createdAt: string): number {
  const created = Date.parse(createdAt);
  if (Number.isNaN(created)) return 0;
  return Math.max(0, Math.floor((nowMs - created) / DAY_MS));
}

export async function getPortfolioBoardAsync(app: AppContext, user: { id: string; roles: readonly string[] }): Promise<PortfolioBoard> {
  const now = app.clock.now();
  const nowMs = now.getTime();
  const matters = await listMattersForAsync(app.store, user);

  const queues: PortfolioBoard["queues"] = {
    awaitingSubmission: [],
    awaitingApproval: [],
    awaitingRedactionReview: [],
    awaitingConsent: [],
    blockedByFindings: [],
    readyToRelease: [],
  };
  const actionsByStatus: Record<string, number> = {};
  const rows: PortfolioMatterRow[] = [];
  let mattersOpen = 0;
  let mattersClosed = 0;

  for (const matter of matters) {
    if (matter.status === "open") mattersOpen += 1;
    else mattersClosed += 1;
    const readiness = await getMatterReadinessAsync(app, matter.id);
    let openActions = 0;
    let deliveredActions = 0;
    let oldest: number | null = null;
    const queueItem = (a: ActionReadiness, detail: Record<string, unknown>): PortfolioQueueItem => ({
      matterId: matter.id,
      matterReference: matter.reference,
      actionId: a.actionId,
      actionTitle: a.title,
      actionType: a.type,
      actionStatus: a.status,
      ageDays: ageDays(nowMs, a.createdAt),
      detail,
    });
    for (const a of readiness.actions) {
      actionsByStatus[a.status] = (actionsByStatus[a.status] ?? 0) + 1;
      if (a.status === "draft" || a.status === "submitted" || a.status === "executed") {
        openActions += 1;
        const age = ageDays(nowMs, a.createdAt);
        oldest = oldest === null ? age : Math.max(oldest, age);
      }
      if (a.status === "delivered") deliveredActions += 1;
      if (a.status === "draft") queues.awaitingSubmission.push(queueItem(a, {}));
      if (a.state === "records_complete") queues.readyToRelease.push(queueItem(a, {}));
      if (a.status !== "submitted" && a.status !== "draft") continue;
      for (const it of a.items) {
        if (it.status !== "blocking") continue;
        if (it.id === "approvals" && a.status === "submitted") queues.awaitingApproval.push(queueItem(a, it.detail));
        else if (it.id === "consent") queues.awaitingConsent.push(queueItem(a, it.detail));
        else if (it.id === "redaction" && typeof it.detail["blockingFindings"] === "number" && (it.detail["blockingFindings"] as number) > 0) {
          queues.blockedByFindings.push(queueItem(a, it.detail));
        } else if (it.id === "redaction" && it.actor === "reviewer") queues.awaitingRedactionReview.push(queueItem(a, it.detail));
      }
    }
    rows.push({
      id: matter.id,
      reference: matter.reference,
      title: matter.title,
      status: matter.status,
      openActions,
      deliveredActions,
      blockingItems: readiness.summary.blockingItems,
      oldestOpenActionAgeDays: oldest,
    });
  }

  const byAgeDesc = (x: PortfolioQueueItem, y: PortfolioQueueItem) => y.ageDays - x.ageDays;
  for (const q of Object.values(queues)) q.sort(byAgeDesc);

  return {
    generatedAt: now.toISOString(),
    totals: { mattersOpen, mattersClosed, actionsByStatus },
    counts: Object.fromEntries(Object.entries(queues).map(([k, v]) => [k, v.length])),
    queues,
    matters: rows,
  };
}
