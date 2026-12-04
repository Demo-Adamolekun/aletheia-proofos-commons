import React, { useState } from "react";
import { Pressable, Text, useColorScheme, View } from "react-native";
import { HOW_VERIFICATION_WORKS, KNOWN_LIMITATIONS } from "../content/content";
import { DocPage, DocSections, styles } from "./Doc";

type DocId = "how" | "limits";

/** Docs tab — the offline, bundled documentation: how verification
 *  works and the known limitations, rendered from the drafted
 *  content. No network is used or needed. */
export function DocsScreen({ initialDoc = "how" }: { initialDoc?: DocId }) {
  const [doc, setDoc] = useState<DocId>(initialDoc);
  const dark = useColorScheme() === "dark";
  const fg = dark ? "#f2f2f2" : "#1a1a1a";
  const tabs: { id: DocId; label: string }[] = [
    { id: "how", label: "How verification works" },
    { id: "limits", label: "Known limitations" },
  ];
  return (
    <DocPage title="Docs">
      <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
        {tabs.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            accessibilityState={{ selected: doc === t.id }}
            onPress={() => setDoc(t.id)}
            style={{
              borderWidth: 1,
              borderRadius: 8,
              paddingVertical: 8,
              paddingHorizontal: 12,
              borderColor: dark ? "#555555" : "#bbbbbb",
              backgroundColor: doc === t.id ? (dark ? "#333333" : "#eeeeee") : "transparent",
            }}
          >
            <Text style={{ color: fg, fontSize: 14, fontWeight: "600" }}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
      <DocSections sections={doc === "how" ? HOW_VERIFICATION_WORKS : KNOWN_LIMITATIONS} />
      <Text style={[styles.notice, { color: fg }]}>
        The full evidence-format specification and the specification registry are bundled with the
        verification core in the source repository.
      </Text>
    </DocPage>
  );
}
