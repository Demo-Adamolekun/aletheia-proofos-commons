<<<<<<< HEAD
import React from "react";
import { Text, useColorScheme, View } from "react-native";
import { SAMPLE_PACKAGES } from "../content/content";
import { DocPage, styles } from "./Doc";

/** Verify tab — Phase One M3 shell state. Import, trust-anchor
 *  management and the verification run itself land in M4; this screen
 *  says so plainly and lists the bundled sample packages the M4 flow
 *  will exercise. It performs no verification and claims none. */
=======
import React, { useState } from "react";
import { Pressable, Share, StyleSheet, Switch, Text, useColorScheme, View } from "react-native";
import { APP_VERSION, SAMPLE_PACKAGES } from "../content/content";
import { translate } from "../i18n/strings.mjs";
import { recordVerification } from "../verification/activity.mjs";
import { loadSample } from "../verification/samples.mjs";
import {
  SAMPLES,
  TAMPERS,
  applyTamper,
  buildReport,
  sampleById,
  statusRows,
  verifySample,
} from "../verification/verify-samples.mjs";
import { DocPage, styles } from "./Doc";

/** Verify tab — Phase One M4: verification proper.
 *
 *  Runs the shared verification core (core/verify-core.js) on this
 *  device, through the production mobile crypto provider installed at
 *  startup, against the bundled sample packages — the pinned
 *  conformance corpus — and their published trust material. Strict
 *  (fail-closed) mode is the default, per the documented decision in
 *  PHASE1-PLAN §4 M4; its state is printed on every report. The
 *  flagship section adds the tampering bench: one change applied to a
 *  fresh copy, the same verification re-run, the rejecting check
 *  named. Results render the claim lists, the five-claim status
 *  summary, every check, and the result limits in full; the JSON
 *  report is shareable from the device.
 *
 *  The flow's strings come from the shared generated locale files
 *  (mobile/src/i18n/*.json — English and Spanish, one source with the
 *  web console); the sample list keeps the shell's content records
 *  (content.ts), as on every other screen in this build.
 *
 *  Verification verifies and replays recorded decisions. It never
 *  authorizes anything. */

type Locale = "en" | "es";

interface CoreReport {
  valid: boolean;
  errorCount: number;
  warningCount: number;
  trust: string;
  summary: { matterReference?: string; institution?: string; generatedAt?: string };
  checks: { id: string; ok: boolean; severity: "info" | "warning" | "error"; message: string }[];
  verifiedClaims: string[];
  unverifiedClaims: string[];
  warningClaims: string[];
}

interface BuiltReport extends CoreReport {
  limits: string;
  mode: string;
  verifiedAt: string;
}

/** Runnable samples, in SAMPLES order, with the shell's published
 *  names and notes (content.ts SAMPLE_PACKAGES, first four entries). */
const SAMPLE_UI = SAMPLES.map((s, i) => ({
  id: s.id,
  name: SAMPLE_PACKAGES[i]?.name ?? s.id,
  note: SAMPLE_PACKAGES[i]?.note ?? "",
  demonstrationTsa: s.demonstrationTsa,
}));

const TAMPER_KEYS: Record<string, { label: string; why: string }> = {
  character: { label: "lab.tamperCharacter", why: "lab.tamperCharacterWhy" },
  signature: { label: "lab.tamperSignature", why: "lab.tamperSignatureWhy" },
  "drop-event": { label: "lab.tamperDropEvent", why: "lab.tamperDropEventWhy" },
  "revocation-entry": { label: "lab.tamperRevocation", why: "lab.tamperRevocationWhy" },
};

function ReportView({
  title,
  built,
  locale,
  fg,
  muted,
}: {
  title: string;
  built: BuiltReport;
  locale: Locale;
  fg: string;
  muted: string;
}) {
  const t = (key: string, params?: Record<string, string>): string => translate(locale, key, params);
  const report = built;
  const share = (): void => {
    void Share.share({ message: JSON.stringify(built, null, 2) });
  };
  return (
    <View style={styles.block}>
      <Text accessibilityRole="header" style={[styles.heading, { color: fg }]}>
        {title}
      </Text>
      <Text style={[styles.body, { color: fg, fontWeight: "700" }]}>
        {report.valid ? t("verify.valid") : t("verify.notValid")}: {report.errorCount}{" "}
        {report.errorCount === 1 ? t("verify.problem") : t("verify.problems")}, {report.warningCount}{" "}
        {report.warningCount === 1 ? t("verify.warning") : t("verify.warnings")}.
      </Text>
      {report.summary.matterReference ? (
        <Text style={[styles.body, { color: muted }]}>
          {t("verify.matterLine", {
            ref: report.summary.matterReference,
            institution: report.summary.institution ?? "",
            when: report.summary.generatedAt ?? "",
          })}
        </Text>
      ) : null}
      <Text accessibilityRole="header" style={[styles.heading, { color: fg }]}>
        {t("verify.statusTitle")}
      </Text>
      <Text style={[styles.body, { color: muted }]}>{t("verify.statusNote")}</Text>
      {statusRows(report).map((row) => (
        <View key={row.id} style={local.statusRow}>
          <Text style={[styles.body, { color: fg, fontWeight: "600" }]}>{t(row.labelKey)}</Text>
          <Text
            style={[
              styles.body,
              { color: row.tone === "pass" ? "#1a7f37" : row.tone === "block" ? "#b3261e" : muted },
            ]}
          >
            {t(row.textKey)}
          </Text>
        </View>
      ))}
      <Text style={[styles.body, { color: muted }]}>
        {t("lab.verifiedClaims")}: {report.verifiedClaims.join(", ") || t("lab.none")} · {t("lab.unverifiedClaims")}:{" "}
        {report.unverifiedClaims.join(", ") || t("lab.none")} · {t("lab.warningClaims")}:{" "}
        {report.warningClaims.join(", ") || t("lab.none")}
      </Text>
      {report.checks.map((c, i) => (
        <View key={i} style={local.checkRow}>
          <Text style={[styles.body, { color: c.severity === "error" ? "#b3261e" : c.severity === "warning" ? "#9a6700" : "#1a7f37" }]}>
            {c.severity === "error" ? "✗" : c.severity === "warning" ? "!" : "✓"}
          </Text>
          <View style={local.checkText}>
            <Text style={[styles.body, { color: fg, fontWeight: "600", marginBottom: 0 }]}>{c.id}</Text>
            <Text style={[styles.body, { color: muted }]}>{c.message}</Text>
          </View>
        </View>
      ))}
      <Text style={[styles.body, { color: muted }]}>{built.limits}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("lab.downloadReport")}
        onPress={share}
        style={[local.actionButton, { borderColor: muted }]}
      >
        <Text style={{ color: fg, fontSize: 15, fontWeight: "600" }}>{t("lab.downloadReport")}</Text>
      </Pressable>
    </View>
  );
}

>>>>>>> origin/main
export function VerifyScreen() {
  const dark = useColorScheme() === "dark";
  const fg = dark ? "#f2f2f2" : "#1a1a1a";
  const muted = dark ? "#b8b8b8" : "#444444";
<<<<<<< HEAD
  return (
    <DocPage title="Verify">
      <Text style={[styles.body, { color: muted }]}>
        Independent verification runs entirely on this device: import an evidence package, pin the
        trust material you obtained independently, and see exactly which claims verify, which do
        not, and under what trust assumptions. Strict (fail-closed) mode is the default.
      </Text>
      <Text style={[styles.body, { color: muted }]}>
        Package importing and the verification flow arrive in the next Phase One milestone (M4).
        This build contains the app shell, the bundled sample packages below, and the
        conformance-tested verification core they will run on.
=======
  const border = dark ? "#555555" : "#bbbbbb";

  const [locale, setLocale] = useState<Locale>("en");
  const [sampleId, setSampleId] = useState<string>("flagship");
  const [strict, setStrict] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<BuiltReport | null>(null);
  const [tampered, setTampered] = useState<BuiltReport | null>(null);

  const t = (key: string, params?: Record<string, string>): string => translate(locale, key, params);
  const selected = SAMPLE_UI.find((s) => s.id === sampleId) ?? SAMPLE_UI[0];

  const runOnce = async (tamperId: string | null): Promise<BuiltReport> => {
    const descriptor = sampleById(sampleId);
    const { pkg, trustedKeys, tsaRootFingerprint } = loadSample(sampleId);
    const target = tamperId ? applyTamper(pkg, tamperId) : pkg;
    const report = (await verifySample(target, {
      trustedKeys,
      tsaRootFingerprint,
      failClosed: strict,
    })) as CoreReport;
    const built = buildReport({
      sampleId,
      tamperId,
      report,
      failClosed: strict,
      trustMaterial: {
        trustedKeysFile: descriptor?.trustedKeysFile ?? null,
        tsaRootFingerprint: tsaRootFingerprint ?? null,
        tsaDemonstration: !!descriptor?.demonstrationTsa,
      },
      appVersion: APP_VERSION,
      verifiedAt: new Date().toISOString(),
    }) as BuiltReport;
    recordVerification({
      sampleId,
      tamperId,
      valid: report.valid,
      failClosed: strict,
      at: built.verifiedAt,
    });
    return built;
  };

  const run = async (tamperId: string | null): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      if (tamperId) {
        if (!baseline) setBaseline(await runOnce(null));
        setTampered(await runOnce(tamperId));
      } else {
        setBaseline(await runOnce(null));
        setTampered(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const reset = (): void => {
    setBaseline(null);
    setTampered(null);
    setError(null);
  };

  return (
    <DocPage title={t("verify.title")}>
      <View style={local.localeRow}>
        {(["en", "es"] as Locale[]).map((l) => (
          <Pressable
            key={l}
            accessibilityRole="button"
            accessibilityState={{ selected: locale === l }}
            accessibilityLabel={l === "en" ? "English" : "Español"}
            onPress={() => setLocale(l)}
            style={[local.localeButton, { borderColor: locale === l ? fg : border }]}
          >
            <Text style={{ color: fg, fontSize: 13, fontWeight: locale === l ? "700" : "400" }}>
              {l === "en" ? "EN" : "ES"}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={[styles.body, { color: muted }]}>
        Independent verification runs entirely on this device: pick a bundled sample package, and
        see exactly which claims verify, which do not, and under what trust assumptions. No account,
        no server, nothing is sent anywhere.
>>>>>>> origin/main
      </Text>
      <Text accessibilityRole="header" style={[styles.heading, { color: fg }]}>
        Bundled sample packages
      </Text>
<<<<<<< HEAD
      {SAMPLE_PACKAGES.map((s) => (
        <View key={s.name} style={styles.block}>
          <Text style={[styles.body, { color: fg, fontWeight: "600", marginBottom: 2 }]}>{s.name}</Text>
          <Text style={[styles.body, { color: muted }]}>{s.note}</Text>
        </View>
      ))}
=======
      {SAMPLE_UI.map((s) => (
        <Pressable
          key={s.id}
          accessibilityRole="button"
          accessibilityState={{ selected: sampleId === s.id }}
          accessibilityLabel={s.name}
          onPress={() => {
            setSampleId(s.id);
            reset();
          }}
          style={[local.sampleButton, { borderColor: sampleId === s.id ? fg : border }]}
        >
          <Text style={[styles.body, { color: fg, fontWeight: "600", marginBottom: 2 }]}>{s.name}</Text>
          <Text style={[styles.body, { color: muted, marginBottom: 0 }]}>{s.note}</Text>
        </Pressable>
      ))}
      {selected?.demonstrationTsa ? (
        <Text style={[styles.body, { color: muted }]}>
          DEMONSTRATION: this sample&rsquo;s timestamp authority is a test root. Its fingerprint is
          a test anchor, never a production trust anchor.
        </Text>
      ) : null}
      <View style={local.switchRow}>
        <Switch
          value={strict}
          onValueChange={(v) => {
            setStrict(v);
            reset();
          }}
          accessibilityLabel={t("lab.strictLabel")}
        />
        <Text style={[styles.body, local.switchLabel, { color: fg }]}>{t("lab.strictLabel")}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("verify.button")}
        disabled={busy}
        onPress={() => void run(null)}
        style={[local.actionButton, { borderColor: border, opacity: busy ? 0.5 : 1 }]}
      >
        <Text style={{ color: fg, fontSize: 15, fontWeight: "600" }}>
          {busy ? t("verify.verifying") : t("verify.button")}
        </Text>
      </Pressable>
      {error ? (
        <Text style={[styles.body, { color: "#b3261e" }]}>{error}</Text>
      ) : null}
      {baseline ? (
        <ReportView title={t("lab.originalTitle")} built={baseline} locale={locale} fg={fg} muted={muted} />
      ) : null}
      {sampleId === "flagship" ? (
        <View style={styles.block}>
          <Text accessibilityRole="header" style={[styles.heading, { color: fg }]}>
            {t("lab.tamperTitle")}
          </Text>
          <Text style={[styles.body, { color: muted }]}>{t("lab.tamperIntro")}</Text>
          {TAMPERS.map((tamper) => (
            <View key={tamper.id} style={styles.block}>
              <Text style={[styles.body, { color: fg, fontWeight: "600", marginBottom: 2 }]}>
                {t(TAMPER_KEYS[tamper.id]?.label ?? tamper.id)}
              </Text>
              <Text style={[styles.body, { color: muted }]}>{t(TAMPER_KEYS[tamper.id]?.why ?? "")}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("lab.runTamper")}
                disabled={busy}
                onPress={() => void run(tamper.id)}
                style={[local.actionButton, { borderColor: border, opacity: busy ? 0.5 : 1 }]}
              >
                <Text style={{ color: fg, fontSize: 15, fontWeight: "600" }}>{t("lab.runTamper")}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {tampered ? (
        <ReportView title={t("lab.tamperedTitle")} built={tampered} locale={locale} fg={fg} muted={muted} />
      ) : null}
>>>>>>> origin/main
      <Text style={[styles.body, { color: muted }]}>
        Verification verifies and replays recorded decisions. It never authorizes anything.
      </Text>
    </DocPage>
  );
}
<<<<<<< HEAD
=======

const local = StyleSheet.create({
  localeRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  localeButton: { borderWidth: 1, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 12 },
  sampleButton: { borderWidth: 1, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 8 },
  switchRow: { flexDirection: "row", alignItems: "center", marginVertical: 8 },
  switchLabel: { flex: 1, marginLeft: 10, marginBottom: 0 },
  actionButton: { borderWidth: 1, borderRadius: 8, paddingVertical: 12, paddingHorizontal: 14, marginVertical: 8, alignItems: "center" },
  statusRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  checkRow: { flexDirection: "row", gap: 8 },
  checkText: { flex: 1 },
});
>>>>>>> origin/main
