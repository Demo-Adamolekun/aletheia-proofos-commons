import { checkLabel } from "../messages";
import { useLang } from "../i18n";
import type { MatterReadiness, ReadinessItem } from "../types";

// The per-matter proof-readiness checklist (A10): the release gate's record
// prerequisites in plain language — satisfied, blocking, and who must act.
// It is a read model over recorded state; the gate re-verifies everything
// when a release is attempted, and this list never authorizes anything.

function detailLine(item: ReadinessItem, t: (key: string, params?: Record<string, string>) => string): string | null {
  const d = item.detail;
  if (item.id === "approvals") {
    if (d["rejected"] === true) return t("readiness.rejected");
    return t("readiness.approvalsDetail", { valid: String(d["valid"] ?? 0), required: String(d["required"] ?? 0) });
  }
  if (item.id === "redaction") {
    if (typeof d["blockingFindings"] === "number" && (d["blockingFindings"] as number) > 0) {
      return t("readiness.blockingFindings", { n: String(d["blockingFindings"]) });
    }
    if (d["changesRequired"] === true) return t("readiness.changesRequired");
    if (typeof d["findings"] === "number" && (d["findings"] as number) > 0) return t("readiness.findings", { n: String(d["findings"]) });
    return null;
  }
  if (item.id === "consent" && d["required"] === true) return t("readiness.consentDetail");
  return null;
}

export function ReadinessItems({ items }: { items: ReadinessItem[] }): React.JSX.Element {
  const { t } = useLang();
  return (
    <ol className="gate" aria-label={t("readiness.listLabel")}>
      {items.map((item) => {
        const detail = detailLine(item, t);
        const satisfied = item.status === "satisfied";
        return (
          <li key={item.id} className={satisfied ? "gate-pass" : "gate-fail"}>
            <span className="glyph" aria-hidden="true">
              {satisfied ? "✓" : "✗"}
            </span>
            <span className="gate-name">{checkLabel(item.id)}</span>
            <span className="gate-why">
              {satisfied ? t("readiness.satisfied") : t("readiness.blocking")}
              {detail ? <> — {detail}</> : null}
              {!satisfied && item.actor ? <> · {t("readiness.whoActs", { actor: t(`readiness.actor.${item.actor}`) })}</> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function ReadinessChecklist({ readiness, matterId }: { readiness: MatterReadiness; matterId: string }): React.JSX.Element {
  const { t } = useLang();
  return (
    <div>
      <p className="muted">{t("readiness.intro")}</p>
      <p>
        {t("readiness.summary", {
          ready: String(readiness.summary.actionsReady),
          total: String(readiness.summary.actionsTotal),
          blocking: String(readiness.summary.blockingItems),
        })}
      </p>
      <h3>{t("readiness.matterLevel")}</h3>
      <ReadinessItems items={readiness.items} />
      {readiness.actions.map((a) => (
        <div key={a.actionId} className="readiness-action">
          <h3>
            <a href={`#/matters/${matterId}/actions/${a.actionId}`}>{a.title}</a>{" "}
            <span className="small muted">{t(`readiness.state.${a.state}`)}</span>
          </h3>
          {a.items.length > 0 ? <ReadinessItems items={a.items} /> : null}
        </div>
      ))}
      {readiness.actions.length === 0 ? <p className="muted">{t("readiness.noActions")}</p> : null}
    </div>
  );
}
