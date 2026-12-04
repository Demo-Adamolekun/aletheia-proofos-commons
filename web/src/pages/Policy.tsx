import { get } from "../api";
import { actionLabel, findingLabel, recipientLabel, roleLabel, when } from "../messages";
import { t as translate, useLang } from "../i18n";
import { Hash, LoadError, useLoad } from "../ui";
import type { PoliciesResponse, PolicyDefinition } from "../types";

const roles = (xs: string[]): string => xs.map((r) => roleLabel(r)).join(translate("policy.orJoin"));
const hours = (s: number): string => (s % 3600 === 0 ? translate("policy.hours", undefined, { n: String(s / 3600) }) : translate("policy.minutes", undefined, { n: String(Math.round(s / 60)) }));

export function PolicyRules({ definition }: { definition: PolicyDefinition }): React.JSX.Element {
  const { t } = useLang();
  return (
    <table className="table policy" tabIndex={0}>
      <thead>
        <tr>
          <th>{t("policy.action")}</th>
          <th>{t("policy.approvals")}</th>
          <th>{t("policy.whoMayRelease")}</th>
          <th>{t("policy.consent")}</th>
          <th>{t("policy.redaction")}</th>
          <th>{t("policy.recipients")}</th>
        </tr>
      </thead>
      <tbody>
        {Object.entries(definition.actionRules).map(([type, r]) => (
          <tr key={type}>
            <th scope="row">{actionLabel(type)}</th>
            <td>{t("policy.approvalsDetail", { count: String(r.requiredApprovals), roles: roles(r.approverRoles), hours: hours(r.approvalTtlSeconds) })}</td>
            <td>{roles(r.executorRoles)}</td>
            <td>{r.consent.required ? (r.consent.mustCoverRecipient ? t("policy.consentRequiredRecipient") : t("policy.consentRequired")) : t("common.notRequired")}</td>
            <td>
              {r.redaction.reviewRequired ? t("policy.redactionBy", { roles: roles(r.redaction.reviewerRoles) }) : t("common.notRequired")}
              {r.redaction.blockingCategories.length ? <div className="small muted">{t("policy.neverReleasable", { list: r.redaction.blockingCategories.map((c) => findingLabel(c)).join(", ") })}</div> : null}
            </td>
            <td>{r.allowedRecipientKinds.map((k) => recipientLabel(k)).join(", ")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PolicyPage(): React.JSX.Element {
  const { t } = useLang();
  const p = useLoad(() => get<PoliciesResponse>("/api/policies"), []);
  if (p.error) return <LoadError error={p.error} onRetry={p.reload} />;
  if (!p.data) return <p className="muted">{t("policy.loading")}</p>;
  const a = p.data.active;
  return (
    <section>
      <h1>{t("policy.title")}</h1>
      <p>{t("policy.inForceSince", { name: a.definition.name, version: String(a.version), when: when(a.activatedAt) })}</p>
      <p>{a.definition.description}</p>
      {a.definition.description.includes("Default v17") ? <p className="small muted">{t("policy.templateNote")}</p> : null}
      <PolicyRules definition={a.definition} />
      <h2>{t("policy.alwaysTrue")}</h2>
      <ul>
        <li>{t("policy.rule1")}</li>
        <li>{t("policy.rule2")}</li>
        <li>{t("policy.rule3")}</li>
        <li>{t("policy.rule4")}</li>
        <li>{t("policy.rule5")}</li>
      </ul>
      <p className="small muted">
        {t("policy.fingerprint")} <Hash value={a.definitionHash} length={16} />. {a.integrityVerified ? t("policy.integrityPassed") : t("policy.integrityFailed")}
      </p>
    </section>
  );
}
