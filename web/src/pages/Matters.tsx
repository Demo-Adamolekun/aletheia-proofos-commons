import { useState } from "react";
import { get, post } from "../api";
import { categoryLabel, when } from "../messages";
import { Empty, Field, LoadError, Notice, Status, SyntheticTag, useAction, useLoad } from "../ui";
import { navigate } from "../nav";
import { useLang } from "../i18n";
import type { MatterSummary, Meta, User } from "../types";

interface NewMatterFormState {
  title: string;
  category: string;
  clientName: string;
  description: string;
  isSynthetic: boolean;
}

function NewMatterForm({ meta, onCreated }: { meta: Meta | null; onCreated: (m: MatterSummary) => void }): React.JSX.Element {
  const { t } = useLang();
  const [form, setForm] = useState<NewMatterFormState>({ title: "", category: "housing", clientName: "", description: "", isSynthetic: false });
  const { busy, notice, run } = useAction();
  const set =
    (k: "title" | "category" | "clientName" | "description") =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>): void =>
      setForm({ ...form, [k]: e.target.value });
  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const res = await run(() => post<{ matter: MatterSummary }>("/api/matters", form));
    if (res) onCreated(res.matter);
  };
  return (
    <form className="panel form-grid" onSubmit={submit}>
      <h2>{t("matters.openForm")}</h2>
      <Field label={t("matters.formTitle")} id="m-title">
        <input id="m-title" value={form.title} onChange={set("title")} required maxLength={200} />
      </Field>
      <Field label={t("matters.category")} id="m-category">
        <select id="m-category" value={form.category} onChange={set("category")}>
          {(meta?.matterCategories ?? ["housing", "public_benefits", "immigration", "consumer", "family", "employment", "other"]).map((c) => (
            <option key={c} value={c}>
              {categoryLabel(c)}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t("matters.clientName")} id="m-client">
        <input id="m-client" value={form.clientName} onChange={set("clientName")} required maxLength={200} />
      </Field>
      <Field label={t("matters.whatHappened")} id="m-desc" hint={t("matters.whatHappenedHint")}>
        <textarea id="m-desc" rows={4} value={form.description} onChange={set("description")} required maxLength={10000} />
      </Field>
      <label className="check">
        <input type="checkbox" checked={form.isSynthetic} onChange={(e) => setForm({ ...form, isSynthetic: e.target.checked })} /> {t("matters.markSynthetic")}
      </label>
      <Notice notice={notice} />
      <div className="actions">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? t("matters.opening") : t("matters.openButton")}
        </button>
      </div>
    </form>
  );
}

export function MattersPage({ user, meta }: { user: User; meta: Meta | null }): React.JSX.Element {
  const { t } = useLang();
  const { data, error, loading, reload } = useLoad(() => get<{ matters: MatterSummary[] }>("/api/matters"), []);
  const [showForm, setShowForm] = useState(false);
  const canCreate = user.permissions.includes("matters.create");
  // The guided tour's "open a matter" step marks the seeded licensing
  // matter when it is in the list, and the first matter otherwise.
  const tourMatterId = data ? (data.matters.find((m) => m.reference === "M-2026-841701")?.id ?? data.matters[0]?.id) : undefined;
  return (
    <section data-tour="matters-list">
      <div className="page-head">
        <h1>{t("matters.title")}</h1>
        {canCreate ? (
          <button type="button" className="primary" onClick={() => setShowForm(!showForm)}>
            {showForm ? t("matters.closeForm") : t("matters.openForm")}
          </button>
        ) : null}
      </div>
      {showForm ? (
        <NewMatterForm
          meta={meta}
          onCreated={(m) => {
            setShowForm(false);
            reload();
            navigate(`/matters/${m.id}`);
          }}
        />
      ) : null}
      {error ? <LoadError error={error} onRetry={reload} /> : null}
      {loading && !data ? <p className="muted">{t("matters.loading")}</p> : null}
      {data && data.matters.length === 0 ? <Empty>{t("matters.empty")} {canCreate ? t("matters.emptyHint") : t("matters.emptyHintNoCreate")}</Empty> : null}
      {data && data.matters.length > 0 ? (
        <table className="table" tabIndex={0}>
          <thead>
            <tr>
              <th>{t("matters.ref")}</th>
              <th>{t("matters.matter")}</th>
              <th>{t("matters.category")}</th>
              <th>{t("matters.status")}</th>
              <th className="num">{t("matters.openActions")}</th>
              <th className="num">{t("matters.delivered")}</th>
              <th>{t("matters.opened")}</th>
            </tr>
          </thead>
          <tbody>
            {data.matters.map((m) => (
              <tr key={m.id}>
                <td>
                  <a href={`#/matters/${m.id}`}>{m.reference}</a>
                </td>
                <td>
                  <a href={`#/matters/${m.id}`} className="matter-title" data-tour={m.id === tourMatterId ? "matter-row" : undefined}>
                    {m.title}
                  </a>
                  {m.isSynthetic ? <SyntheticTag /> : null}
                </td>
                <td>{categoryLabel(m.category)}</td>
                <td>
                  <Status value={m.status} />
                </td>
                <td className="num">{m.openActions}</td>
                <td className="num">{m.deliveredActions}</td>
                <td>{when(m.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}
