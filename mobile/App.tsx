import { StatusBar } from "expo-status-bar";
import React, { useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, useColorScheme, View } from "react-native";
import { ActivityScreen } from "./src/screens/ActivityScreen";
import { DocsScreen } from "./src/screens/DocsScreen";
import { HomeScreen, type HomeAction } from "./src/screens/HomeScreen";
import { MoreScreen } from "./src/screens/MoreScreen";
import { VerifyScreen } from "./src/screens/VerifyScreen";
import { installVerificationProvider } from "./src/verification/install-provider.mjs";

// One crypto path on every platform: install the conformance-tested
// mobile provider into the shared seam before anything verifies.
<<<<<<< HEAD
// (M3 shell: no screen runs a verification yet — that is M4 — but the
// provider is wired now so the shell and the verification build run
// the identical stack the conformance harness gates.)
=======
// (The provider was wired in the M3 shell, before any screen ran a
// verification, so the shell and the M4 verification build run the
// identical stack the conformance harness gates.)
>>>>>>> origin/main
installVerificationProvider();

type Tab = "home" | "verify" | "docs" | "activity" | "more";
const TABS: { id: Tab; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "verify", label: "Verify" },
  { id: "docs", label: "Docs" },
  { id: "activity", label: "Activity" },
  { id: "more", label: "More" },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("home");
  const [docsKey, setDocsKey] = useState(0);
  const dark = useColorScheme() === "dark";
  const fg = dark ? "#f2f2f2" : "#1a1a1a";
  const barBg = dark ? "#111111" : "#f7f7f7";

  const onHomeAction = (a: HomeAction) => {
    if (a === "verify" || a === "sample") setTab("verify");
    else {
      setDocsKey((k) => k + 1);
      setTab("docs");
    }
  };

  return (
    <SafeAreaView style={[local.root, { backgroundColor: dark ? "#000000" : "#ffffff" }]}>
      <StatusBar style={dark ? "light" : "dark"} />
      <View style={local.body}>
        {tab === "home" && <HomeScreen onAction={onHomeAction} />}
        {tab === "verify" && <VerifyScreen />}
        {tab === "docs" && <DocsScreen key={docsKey} />}
        {tab === "activity" && <ActivityScreen />}
        {tab === "more" && <MoreScreen />}
      </View>
      <View style={[local.tabBar, { backgroundColor: barBg }]} accessibilityRole="tablist">
        {TABS.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.id }}
            accessibilityLabel={t.label}
            onPress={() => setTab(t.id)}
            style={local.tabButton}
          >
            <Text
              style={{
                color: fg,
                fontSize: 13,
                fontWeight: tab === t.id ? "700" : "400",
                textDecorationLine: tab === t.id ? "underline" : "none",
              }}
            >
              {t.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const local = StyleSheet.create({
  root: { flex: 1 },
  body: { flex: 1 },
  tabBar: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#888888",
    paddingVertical: 10,
  },
  tabButton: { flex: 1, alignItems: "center", paddingVertical: 4 },
});
