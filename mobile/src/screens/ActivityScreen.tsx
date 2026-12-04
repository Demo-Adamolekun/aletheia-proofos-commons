import React from "react";
import { Text, useColorScheme } from "react-native";
import { DocPage, styles } from "./Doc";

/** Activity tab — local verification history (this device only).
 *  Verification itself lands in M4, so the honest state of this
 *  screen in the shell build is an empty record, stated as such. */
export function ActivityScreen() {
  const dark = useColorScheme() === "dark";
  const muted = dark ? "#b8b8b8" : "#444444";
  return (
    <DocPage title="Activity">
      <Text style={[styles.body, { color: muted }]}>
        No verifications have been run on this device yet.
      </Text>
      <Text style={[styles.body, { color: muted }]}>
        When verification lands (Phase One M4), this tab shows the local verification history —
        what was verified, when, and under which trust material — stored only on this device and
        deletable at any time. Nothing is sent anywhere.
      </Text>
    </DocPage>
  );
}
