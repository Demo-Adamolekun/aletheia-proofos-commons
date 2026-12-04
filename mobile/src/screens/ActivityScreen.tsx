<<<<<<< HEAD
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
=======
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, useColorScheme, View } from "react-native";
import { clearActivity, listActivity } from "../verification/activity.mjs";
import { DocPage, styles } from "./Doc";

/** Activity tab — local verification history (this device only).
 *
 *  Shows the runs recorded by the Verify tab in this session: what
 *  was verified, when, in which mode, and the result. The record is
 *  kept in memory on this device only — never written to storage,
 *  never sent anywhere, gone when the app closes — and can be cleared
 *  here at any time. */
export function ActivityScreen() {
  const dark = useColorScheme() === "dark";
  const fg = dark ? "#f2f2f2" : "#1a1a1a";
  const muted = dark ? "#b8b8b8" : "#444444";
  const [, setTick] = useState(0);
  const entries = listActivity();
  return (
    <DocPage title="Activity">
      {entries.length === 0 ? (
        <Text style={[styles.body, { color: muted }]}>
          No verifications have been run on this device yet.
        </Text>
      ) : (
        entries.map((e, i) => (
          <View key={i} style={styles.block}>
            <Text style={[styles.body, { color: fg, fontWeight: "600", marginBottom: 2 }]}>
              {e.sampleId}
              {e.tamperId ? ` — tampered copy (${e.tamperId})` : ""}
            </Text>
            <Text style={[styles.body, { color: muted }]}>
              {e.valid ? "Valid" : "Not valid"} · {e.failClosed ? "strict (fail-closed)" : "ordinary"} · {e.at}
            </Text>
          </View>
        ))
      )}
      <Text style={[styles.body, { color: muted }]}>
        This is the local verification history for this session — what was verified, when, in which
        mode, and the result. It is kept in memory on this device only, is never sent anywhere, and
        is gone when the app closes.
      </Text>
      {entries.length > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear verification history"
          onPress={() => {
            clearActivity();
            setTick((n) => n + 1);
          }}
          style={[local.clearButton, { borderColor: dark ? "#555555" : "#bbbbbb" }]}
        >
          <Text style={{ color: fg, fontSize: 15, fontWeight: "600" }}>Clear verification history</Text>
        </Pressable>
      ) : null}
    </DocPage>
  );
}

const local = StyleSheet.create({
  clearButton: { borderWidth: 1, borderRadius: 8, paddingVertical: 12, paddingHorizontal: 14, marginTop: 8, alignItems: "center" },
});
>>>>>>> origin/main
