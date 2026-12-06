import { useState } from "react";
import { get, post } from "../api";
import { useLang } from "../i18n";
import { Empty, Field, LoadError, Notice, useAction, useLoad } from "../ui";
import type { ControlDefinition, User } from "../types";

// Control Library page (RFC-098): the controls the institution holds
// itself to, the record types that evidence each one, and the framework
// mapping references reviewers can follow. Coverage itself lives on each
// matter (computed from its records); this page is the library. Adding a
// control is append-only — a definition is corrected under a new key,
// never rewritten.
export function ControlsPage({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const canManage = user.permissions.includes("controls.manage");
  const list = useLoad(() => get<{ controls: ControlDefinition[] }>("/api/control-library"), []);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ controlKey: "", name: "", description: "", evidenceObjectTypes: "", frameworkRefs: "" });

  const set =
    (k: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void =>
      setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const types = form.evidenceObjectTypes.split("\n").map((x) => x.trim()).filter((x) => x.length > 0);
    const refs = form.frameworkRefs
      .split("\n")
      .map((x) => x.trim())
      .filter((x) => x.length > 0)
      .map((line) => {
        const idx = line.indexOf("|");
        return idx < 0
          ? { framework: "", reference: line }
          : { framework: line.slice(0, idx).trim(), reference: line.slice(idx + 1).trim() };
      });
    const res = await action.run(
      () =>
        post<{ control: ControlDefinition }>("/api/control-library", {
          controlKey: form.controlKey,
          name: form.name,
          description: form.description,
          evidenceObjectTypes: types,
          frameworkRefs: refs,
        }),
      t("controls.added"),
    );
    if (res) {
      setCreating(false);
      setForm({ controlKey: "", name: "", description: "", evidenceObjectTypes: "", frameworkRefs: "" });
      list.reload();
    }
  };

  return (
    <main>
      <div className="section-head">
        <h1>{t("controls.heading")}</h1>
        {canManage ? (
          <button type="button" onClick={() => setCreating(!creating)}>
            {t("controls.new")}
          </button>
        ) : null}
      </div>
      <p className="muted">{t("controls.intro")}</p>
      <Notice notice={action.notice} />
      {creating ? (
        <form className="panel form-grid" onSubmit={submit}>
          <Field label={t("controls.key")} id="c-key" hint={t("controls.keyHelp")}>
            <input id="c-key" value={form.controlKey} onChange={set("controlKey")} required maxLength={100} />
          </Field>
          <Field label={t("controls.name")} id="c-name">
            <input id="c-name" value={form.name} onChange={set("name")} required maxLength={200} />
          </Field>
          <Field label={t("controls.description")} id="c-desc">
            <textarea id="c-desc" value={form.description} onChange={set("description")} required maxLength={2000} />
          </Field>
          <Field label={t("controls.evidenceTypes")} id="c-types" hint={t("controls.evidenceTypesHelp")}>
            <textarea id="c-types" value={form.evidenceObjectTypes} onChange={set("evidenceObjectTypes")} required />
          </Field>
          <Field label={t("controls.frameworkRefs")} id="c-refs" hint={t("controls.frameworkRefsHelp")}>
            <textarea id="c-refs" value={form.frameworkRefs} onChange={set("frameworkRefs")} />
          </Field>
          <div className="actions">
            <button type="submit" className="primary" disabled={action.busy}>
              {t("controls.save")}
            </button>
            <button type="button" onClick={() => setCreating(false)}>
              {t("common.cancel")}
            </button>
          </div>
        </form>
      ) : null}
      {list.error ? <LoadError error={list.error} onRetry={list.reload} /> : null}
      {!list.data && !list.error ? <p className="muted">{t("common.loading")}</p> : null}
      {list.data && list.data.controls.length === 0 ? <Empty>{t("controls.none")}</Empty> : null}
      {list.data
        ? list.data.controls.map((c) => (
            <article className="panel" key={c.controlId}>
              <h3>
                {c.name} <span className="row-meta">{c.controlKey}</span>
              </h3>
              <p>{c.description}</p>
              <p className="row-meta">
                {t("controls.evidencedBy")}: {c.evidenceObjectTypes.join(", ")} · {c.origin === "standard" ? t("controls.originStandard") : t("controls.originInstitution")}
              </p>
              {c.frameworkRefs.length > 0 ? (
                <ul className="rows">
                  {c.frameworkRefs.map((r, i) => (
                    <li key={i}>
                      <span className="row-meta">{r.framework}</span> {r.reference}
                    </li>
                  ))}
                </ul>
              ) : null}
            </article>
          ))
        : null}
      <p className="muted small">{t("controls.notice")}</p>
    </main>
  );
}
