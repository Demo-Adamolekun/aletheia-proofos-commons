import { useState } from "react";
import { get } from "../api";
import { useLang } from "../i18n";
import { LoadError, useLoad } from "../ui";
import type { DesignLineageResponse, LineageFamily, LineageStatus } from "../types";

// Design Lineage page: the family/RFC linkage map, served by GET
// /api/lineage from the generated data module (scripts/
// generate-design-lineage.mjs). It presents the five design families, the
// RFCs that carry each family's substance, the hub table, the full
// cross-reference table, and a truthful implementation status per RFC and
// per family — the build programme's public scoreboard. A design is shown
// as implemented only where it is actually running; rejected or quarantined
// mechanisms are recorded with their reasons and are not built.
export function LineagePage(): React.JSX.Element {
  const { t } = useLang();
  const p = useLoad(() => get<DesignLineageResponse>("/api/lineage"), []);
  const [query, setQuery] = useState("");
  if (p.error) return <LoadError error={p.error} onRetry={p.reload} />;
  if (!p.data) return <p className="muted">{t("lineage.loading")}</p>;
  const lineage = p.data.lineage;

  const statusLabel = (s: LineageStatus): string =>
    s === "baseline"
      ? t("lineage.status.baseline")
      : s === "console"
        ? t("lineage.status.console")
        : s === "in-build"
          ? t("lineage.status.inbuild")
          : s === "rejected"
            ? t("lineage.status.rejected")
            : t("lineage.status.design");

  const familyName = (id: string): string => lineage.families.find((f) => f.id === id)?.name ?? id;

  const counts = new Map<LineageStatus, number>();
  for (const rfc of lineage.rfcs) counts.set(rfc.status, (counts.get(rfc.status) ?? 0) + 1);
  const countLine = (["baseline", "console", "in-build", "design-only", "rejected"] as LineageStatus[])
    .filter((s) => (counts.get(s) ?? 0) > 0)
    .map((s) => `${statusLabel(s)}: ${counts.get(s)}`)
    .join(" · ");

  const q = query.trim().toLowerCase();
  const visibleRfcs = q
    ? lineage.rfcs.filter((rfc) =>
        [rfc.id, rfc.title, statusLabel(rfc.status), ...rfc.families.map((f) => familyName(f.family))]
          .join(" ")
          .toLowerCase()
          .includes(q),
      )
    : lineage.rfcs;

  const familySection = (fam: LineageFamily): React.JSX.Element => (
    <article key={fam.id} className="card">
      <h3>{fam.name}</h3>
      <p>{fam.purpose}</p>
      <dl>
        <dt>{t("lineage.primitive")}</dt>
        <dd>
          <code>{fam.primitive}</code>
        </dd>
        <dt>{t("lineage.coreObjects")}</dt>
        <dd>{fam.coreObjects.join(", ")}</dd>
        <dt>{t("lineage.primaryRfc")}</dt>
        <dd>
          {fam.primaryRfc ? <strong>{fam.primaryRfc}</strong> : <strong>{t("lineage.noPrimary")}</strong>} — {fam.primaryNote}
        </dd>
        {fam.supporting.length > 0 ? (
          <>
            <dt>{t("lineage.supporting")}</dt>
            <dd>
              <ul>
                {fam.supporting.map((s) => (
                  <li key={s.rfc}>
                    <strong>{s.rfc}</strong> — {s.reason}
                  </li>
                ))}
              </ul>
            </dd>
          </>
        ) : null}
        {fam.carriedBy.length > 0 ? (
          <>
            <dt>{t("lineage.carriedBy")}</dt>
            <dd>
              <ul>
                {fam.carriedBy.map((s) => (
                  <li key={s.rfc}>
                    <strong>{s.rfc}</strong> — {s.reason}
                  </li>
                ))}
              </ul>
            </dd>
          </>
        ) : null}
        {fam.notCarried.length > 0 ? (
          <>
            <dt>{t("lineage.notCarried")}</dt>
            <dd>
              <ul>
                {fam.notCarried.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </dd>
          </>
        ) : null}
        <dt>{t("lineage.familyLinks")}</dt>
        <dd>
          {fam.familyLinks.map((id) => familyName(id)).join(", ")} — {fam.familyLinkNotes}
        </dd>
        <dt>{t("lineage.statusTitle")}</dt>
        <dd>
          <strong>{statusLabel(fam.status)}</strong> — {fam.statusNote}
        </dd>
      </dl>
      <p className="small muted">{fam.disclosure}</p>
    </article>
  );

  return (
    <section>
      <h1>{t("lineage.title")}</h1>
      <p className="lede">{t("lineage.intro")}</p>
      <p className="notice notice-info">{countLine}</p>

      <h2>{t("lineage.familiesTitle")}</h2>
      {lineage.families.map(familySection)}

      <h2>{t("lineage.hubsTitle")}</h2>
      <p>{t("lineage.hubsIntro")}</p>
      <table className="table" tabIndex={0}>
        <thead>
          <tr>
            <th>{t("lineage.rfc")}</th>
            <th>{t("lineage.name")}</th>
            <th>{t("lineage.mentions")}</th>
          </tr>
        </thead>
        <tbody>
          {lineage.hubs.map((hub) => (
            <tr key={hub.id}>
              <th scope="row">{hub.id}</th>
              <td>{hub.title}</td>
              <td>{hub.mentions}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>{t("lineage.rfcTableTitle")}</h2>
      <label>
        {t("lineage.searchLabel")}{" "}
        <input type="search" value={query} placeholder={t("lineage.searchPlaceholder")} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <table className="table" tabIndex={0}>
        <thead>
          <tr>
            <th>{t("lineage.rfc")}</th>
            <th>{t("lineage.name")}</th>
            <th>{t("lineage.family")}</th>
            <th>{t("lineage.status")}</th>
            <th>{t("lineage.vehicle")}</th>
            <th>{t("lineage.linksTo")}</th>
          </tr>
        </thead>
        <tbody>
          {visibleRfcs.map((rfc) => (
            <tr key={rfc.id}>
              <th scope="row">{rfc.id}</th>
              <td>{rfc.title}</td>
              <td>
                {rfc.families.map((f) => (
                  <div key={f.family}>
                    {familyName(f.family)} ({t(`lineage.role.${f.role}`)})
                  </div>
                ))}
              </td>
              <td>{statusLabel(rfc.status)}</td>
              <td>
                {rfc.evidence ?? rfc.reason ?? rfc.vehicle ?? "—"}
                {rfc.evidence && rfc.vehicle ? <div>{rfc.vehicle}</div> : null}
              </td>
              <td>{rfc.links.join(", ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {visibleRfcs.length === 0 ? <p className="muted">{t("lineage.noResults")}</p> : null}

      <h2>{t("lineage.exclusionsTitle")}</h2>
      <p>{t("lineage.exclusionsIntro")}</p>
      <table className="table" tabIndex={0}>
        <tbody>
          {lineage.exclusions.map((ex) => (
            <tr key={ex.name}>
              <th scope="row">{ex.name}</th>
              <td>
                {ex.reason} <span className="small muted">({ex.source})</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>{t("lineage.completenessTitle")}</h2>
      <p>{lineage.completeness}</p>
      <p className="small muted">
        {lineage.source} {lineage.authorization}
      </p>
    </section>
  );
}
