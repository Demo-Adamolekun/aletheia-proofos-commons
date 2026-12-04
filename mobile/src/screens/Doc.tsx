import React from "react";
import { ScrollView, StyleSheet, Text, useColorScheme, View } from "react-native";
import type { Section } from "../content/content";

/** Renders drafted document content (Section[]) as a readable,
 *  accessible scrolling page. Shared by Home, Docs and About. */
export function DocSections({ sections }: { sections: Section[] }) {
  const dark = useColorScheme() === "dark";
  const fg = dark ? "#f2f2f2" : "#1a1a1a";
  const muted = dark ? "#b8b8b8" : "#444444";
  return (
    <View>
      {sections.map((s, i) => (
        <View key={i} style={styles.block}>
          {s.heading ? (
            <Text accessibilityRole="header" style={[styles.heading, { color: fg }]}>
              {s.heading}
            </Text>
          ) : null}
          {s.body?.map((p, j) => (
            <Text key={j} style={[styles.body, { color: muted }]}>
              {p}
            </Text>
          ))}
          {s.bullets?.map((b, j) => (
            <View key={j} style={styles.bulletRow}>
              <Text style={[styles.body, { color: muted }]}>{"•  "}</Text>
              <Text style={[styles.body, styles.bulletText, { color: muted }]}>{b}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

export function DocPage({ title, children }: { title: string; children: React.ReactNode }) {
  const dark = useColorScheme() === "dark";
  return (
    <ScrollView
      style={{ backgroundColor: dark ? "#000000" : "#ffffff" }}
      contentContainerStyle={styles.page}
    >
      <Text accessibilityRole="header" style={[styles.title, { color: dark ? "#f2f2f2" : "#1a1a1a" }]}>
        {title}
      </Text>
      {children}
    </ScrollView>
  );
}

export const styles = StyleSheet.create({
  page: { padding: 20, paddingBottom: 40 },
  title: { fontSize: 24, fontWeight: "700", marginBottom: 12 },
  subtitle: { fontSize: 16, marginBottom: 16 },
  heading: { fontSize: 18, fontWeight: "600", marginTop: 8, marginBottom: 6 },
  body: { fontSize: 15, lineHeight: 22, marginBottom: 8 },
  block: { marginBottom: 12 },
  bulletRow: { flexDirection: "row", paddingRight: 12 },
  bulletText: { flex: 1 },
  notice: { fontSize: 13, lineHeight: 19, marginTop: 16 },
});
