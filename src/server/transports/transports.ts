import { createHmac } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "../crypto/hash.js";
import type { Delivery, Transport, TransportResult } from "./types.js";

/**
 * Writes each delivery as a JSON file named by its idempotency key. Suitable for pilots where an
 * operator or another system picks deliveries up from a directory. Re-sending the same delivery is
 * a no-op; sending a different payload under an existing key is refused.
 */
export class FileTransport implements Transport {
  readonly kind = "file" as const;
  readonly target: string;
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    this.target = "file:deliveries";
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  async send(delivery: Delivery): Promise<TransportResult> {
    const path = join(this.dir, `${delivery.idempotencyKey}.json`);
    const document = `${JSON.stringify({ ...delivery, deliveredBy: "aletheia-proofos/17.0.0" }, null, 2)}\n`;
    try {
      writeFileSync(path, document, { flag: "wx", mode: 0o600 });
      return { ok: true, code: "DELIVERED", httpStatus: null, responseSha256: sha256Hex(document), message: "written" };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        const existing = JSON.parse(readFileSync(path, "utf8")) as Delivery;
        if (existing.payloadHash === delivery.payloadHash) {
          return { ok: true, code: "ALREADY_DELIVERED", httpStatus: null, responseSha256: sha256Hex(readFileSync(path)), message: "duplicate suppressed" };
        }
        return { ok: false, code: "IDEMPOTENCY_CONFLICT", httpStatus: null, responseSha256: null, message: "a different payload exists under this key" };
      }
      return { ok: false, code: "WRITE_FAILED", httpStatus: null, responseSha256: null, message: (error as Error).message };
    }
  }
}

/**
 * POSTs each delivery as JSON. Headers: Idempotency-Key, and X-Aletheia-Signature (HMAC-SHA256 of
 * the body, hex) when a webhook secret is configured.
 *
 * This transport has no deduplication of its own, so webhook delivery is at-least-once: a retry
 * POSTs the same delivery again. The Idempotency-Key is the delivery's stable key — the same
 * value on every attempt for that delivery — so a receiver that honours the header can discard
 * the duplicate. A receiver that ignores the header will process a retry twice. (FileTransport
 * above is the transport that guarantees exactly-once, by deduping on the key itself.)
 *
 * HMAC is used here because it is the right tool for this job: authenticating Aletheia to one
 * receiver that shares the secret. It is not used for evidence that third parties must verify;
 * that is what Ed25519 is for (docs/CRYPTOGRAPHY.md §2).
 */
export class WebhookTransport implements Transport {
  readonly kind = "webhook" as const;
  readonly target: string;
  constructor(
    private readonly url: string,
    private readonly secret: string | null,
    private readonly timeoutMs: number,
  ) {
    const parsed = new URL(url);
    this.target = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  }

  async send(delivery: Delivery): Promise<TransportResult> {
    const body = JSON.stringify(delivery);
    const headers: Record<string, string> = { "content-type": "application/json", "idempotency-key": delivery.idempotencyKey };
    if (this.secret) headers["x-aletheia-signature"] = createHmac("sha256", this.secret).update(body).digest("hex");
    try {
      const res = await fetch(this.url, { method: "POST", headers, body, signal: AbortSignal.timeout(this.timeoutMs), redirect: "error" });
      const text = await res.text();
      return {
        ok: res.status >= 200 && res.status < 300,
        code: res.status >= 200 && res.status < 300 ? "DELIVERED" : "HTTP_ERROR",
        httpStatus: res.status,
        responseSha256: sha256Hex(text),
        message: `HTTP ${res.status}`,
      };
    } catch (error) {
      return { ok: false, code: "NETWORK_ERROR", httpStatus: null, responseSha256: null, message: (error as Error).name };
    }
  }
}
