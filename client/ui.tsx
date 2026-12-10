import type { PluginTheme } from "@getpaseo/plugin";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

export function Button({
  theme,
  label,
  primary,
  disabled,
  onPress,
}: {
  theme: PluginTheme;
  label: string;
  primary?: boolean;
  disabled?: boolean;
  onPress(): void;
}) {
  const c = theme.colors;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        borderWidth: 1,
        borderColor: primary ? c.accent : c.border,
        backgroundColor: primary ? c.accent : c.surface2,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 4,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: primary ? c.accentForeground : c.foreground, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

export function Link({ theme, label, onPress }: { theme: PluginTheme; label: string; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ alignSelf: "flex-start", marginTop: 4 }}>
      <Text style={{ color: theme.colors.accent, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}

export function Section({ theme, title, warn, children }: { theme: PluginTheme; title: string; warn?: boolean; children: ReactNode }) {
  const c = theme.colors;
  return (
    <View style={{ marginBottom: 18 }}>
      <Text
        style={{
          color: warn ? c.statusWarning : c.foregroundMuted,
          fontSize: 12,
          fontWeight: "600",
          letterSpacing: 0.5,
          textTransform: "uppercase",
          marginBottom: 8,
        }}
      >
        {warn ? `⚠ ${title}` : title}
      </Text>
      {children}
    </View>
  );
}

export function Card({ theme, warn, children }: { theme: PluginTheme; warn?: boolean; children: ReactNode }) {
  return (
    <View
      style={{
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: warn ? theme.colors.statusWarning : theme.colors.border,
        borderRadius: 10,
        padding: 10,
        marginBottom: 6,
        gap: 4,
      }}
    >
      {children}
    </View>
  );
}

export function Muted({ theme, children }: { theme: PluginTheme; children: ReactNode }) {
  return <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{children}</Text>;
}
