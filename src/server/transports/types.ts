import type { Recipient } from "../domain/actions.js";

/** What leaves the system when a protected action is delivered. */
export interface Delivery {
  idempotencyKey: string;
  executionId: string;
  institution: string;
  matterReference: string;
  actionType: string;
  title: string;
  recipient: Recipient;
  body: string;
  payloadHash: string;
}

export interface TransportResult {
  ok: boolean;
  code: string;
  httpStatus: number | null;
  responseSha256: string | null;
  message: string;
}

/**
 * Delivery is at-least-once: a crash after sending but before recording the outcome causes a retry.
 * Every delivery carries a stable idempotency key so the receiving side can discard duplicates.
 */
export interface Transport {
  readonly kind: "file" | "webhook";
  /** Non-secret description of where deliveries go (no credentials, no query string). */
  readonly target: string;
  send(delivery: Delivery): Promise<TransportResult>;
}
