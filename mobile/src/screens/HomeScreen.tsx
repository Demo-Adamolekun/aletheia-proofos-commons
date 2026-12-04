import React from "react";
import { Pressable, StyleSheet, Text, useColorScheme, View } from "react-native";
import { APP_NAME, APP_POWERED_BY, APP_TAGLINE, CLASSIFICATION_NOTICE, HOME } from "../content/content";
import { DocPage, DocSections, styles } from "./Doc";

export type HomeAction = "verify" | "sample" | "howItWorks";

export function HomeScreen({ onAction }: { onAction: (a: HomeAction) => void }) {
  const dark = useColorScheme() === "dark";
  const fg = dark ? "#f2f2f2" : "#1a1a1a";
  const actionIds: HomeAction[] = ["verify", "sample", "howItWorks"];
  return (
    <DocPage title={APP_NAME}>
      <Text style={[styles.subtitle, { color: fg }]}>{APP_POWERED_BY}</Text>
      <Text style={[local.tagline, { color: fg }]}>{APP_TAGLINE}</Text>
      <Text style={[local.proposition, { color: fg }]}>{HOME.proposition}</Text>
      <DocSections sections={HOME.sections} />
      <View style={local.actions}>
        {HOME.actions.map((label, i) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => onAction(actionIds[i])}
            style={[local.actionButton, { borderColor: dark ? "#555555" : "#bbbbbb" }]}
          >
            <Text style={{ color: fg, fontSize: 15, fontWeight: "600" }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={[styles.notice, { color: fg }]}>{CLASSIFICATION_NOTICE}</Text>
    </DocPage>
  );
}

const local = StyleSheet.create({
  tagline: { fontSize: 15, fontStyle: "italic", marginBottom: 16 },
  proposition: { fontSize: 19, fontWeight: "600", lineHeight: 26, marginBottom: 16 },
  actions: { marginTop: 8, gap: 10 },
  actionButton: { borderWidth: 1, borderRadius: 8, paddingVertical: 12, paddingHorizontal: 14 },
});
