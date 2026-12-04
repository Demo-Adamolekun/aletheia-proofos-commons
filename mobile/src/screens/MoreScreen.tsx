import React from "react";
import { Text, useColorScheme } from "react-native";
import { ABOUT, APP_TAGLINE, CLASSIFICATION_NOTICE } from "../content/content";
import { DocPage, DocSections, styles } from "./Doc";

/** More tab — About (identity, the Clinic / AgentCounselor / ProofOS
 *  relationship, the boundary lines, licence), plus the Phase One
 *  status of Settings and Trust Anchors, which arrive with the
 *  verification flow in M4 and are labelled as such rather than
 *  presented as working controls. */
export function MoreScreen() {
  const dark = useColorScheme() === "dark";
  const fg = dark ? "#f2f2f2" : "#1a1a1a";
  const muted = dark ? "#b8b8b8" : "#444444";
  return (
    <DocPage title="More">
      <Text style={[styles.subtitle, { color: fg }]}>{APP_TAGLINE}</Text>
      <DocSections sections={ABOUT} />
      <Text accessibilityRole="header" style={[styles.heading, { color: fg }]}>
        Settings and trust anchors
      </Text>
      <Text style={[styles.body, { color: muted }]}>
        Trust-anchor management (importing a trusted-keys file, verifying a key fingerprint
        out-of-band, pinning a timestamp-authority root) and the strict-mode setting arrive with
        the verification flow in Phase One M4. Demonstration trust roots are labelled
        DEMONSTRATION at the point of use.
      </Text>
      <Text accessibilityRole="header" style={[styles.heading, { color: fg }]}>
        Language
      </Text>
      <Text style={[styles.body, { color: muted }]}>
        This build's document content is in English. Spanish interface strings are shared with the
        web console through the repository's generated locale files and are being wired into this
        app; no screen in this build claims Spanish parity yet.
      </Text>
      <Text style={[styles.notice, { color: fg }]}>{CLASSIFICATION_NOTICE}</Text>
    </DocPage>
  );
}
