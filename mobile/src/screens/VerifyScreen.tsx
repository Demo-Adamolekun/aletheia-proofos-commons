import React from "react";
import { Text, useColorScheme, View } from "react-native";
import { SAMPLE_PACKAGES } from "../content/content";
import { DocPage, styles } from "./Doc";

/** Verify tab — Phase One M3 shell state. Import, trust-anchor
 *  management and the verification run itself land in M4; this screen
 *  says so plainly and lists the bundled sample packages the M4 flow
 *  will exercise. It performs no verification and claims none. */
export function VerifyScreen() {
  const dark = useColorScheme() === "dark";
  const fg = dark ? "#f2f2f2" : "#1a1a1a";
  const muted = dark ? "#b8b8b8" : "#444444";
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
      </Text>
      <Text accessibilityRole="header" style={[styles.heading, { color: fg }]}>
        Bundled sample packages
      </Text>
      {SAMPLE_PACKAGES.map((s) => (
        <View key={s.name} style={styles.block}>
          <Text style={[styles.body, { color: fg, fontWeight: "600", marginBottom: 2 }]}>{s.name}</Text>
          <Text style={[styles.body, { color: muted }]}>{s.note}</Text>
        </View>
      ))}
      <Text style={[styles.body, { color: muted }]}>
        Verification verifies and replays recorded decisions. It never authorizes anything.
      </Text>
    </DocPage>
  );
}
