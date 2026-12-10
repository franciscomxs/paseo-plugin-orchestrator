import { type PluginSurfaceProps, useSettings, useTranslation } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSwitch,
  TextInput,
} from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Platform, Text, View } from "react-native";
import { invalidPatterns, settingsDefinition, type Settings } from "../shared/settings";
import { messages } from "./i18n";

/** Digits only, clamped to the schema's 0–1440 range; anything else counts as 0 (off). */
const toMinutes = (text: string) => Math.min(1440, Number.parseInt(text.replace(/\D/g, ""), 10) || 0);

const toLines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);

export function createSettingsScreen(onSaved: (settings: Settings) => void) {
  return function SettingsScreen({ theme }: PluginSurfaceProps) {
    const { t } = useTranslation(messages);
    const settings = useSettings(settingsDefinition);
    const [draft, setDraft] = useState<Settings | null>(null);
    const [saved, setSaved] = useState(false);
    // Patterns are edited as raw text so blank lines survive while typing.
    const [patternsText, setPatternsText] = useState<string | null>(null);

    if (settings.status !== "ready") {
      const detail = settings.status === "loading" ? "…" : settings.error;
      return <Text style={{ color: theme.colors.foregroundMuted }}>{detail}</Text>;
    }

    const values = draft ?? settings.values;
    const edit = (patch: Partial<Settings>) => {
      setSaved(false);
      setDraft({ ...values, ...patch });
    };
    const invalid = invalidPatterns(values.hiddenMessagePatterns);
    // Fields are locked while saving, so an edit can never be lost when the save completes.
    const locked = settings.saving;

    async function save() {
      if (settings.status !== "ready") return;
      if (await settings.save(values, settings.revision)) {
        onSaved(values);
        setDraft(null);
        setPatternsText(null);
        setSaved(true);
      }
    }

    return (
      <View>
        <SettingsSection title={t("settings.workspaces")}>
          <SettingsCard>
            <SettingsInput
              label={t("settings.prefix")}
              hint={t("settings.prefixHint")}
              initialValue={values.workspacePrefix}
              disabled={locked}
              onChangeText={(workspacePrefix) => edit({ workspacePrefix })}
            />
          </SettingsCard>
        </SettingsSection>
        <SettingsSection title={t("settings.timeline")}>
          <SettingsCard>
            <SettingsSwitch
              label={t("settings.hideStillWorking")}
              hint={t("settings.hideStillWorkingHint")}
              value={values.hideStillWorkingNotices}
              disabled={locked}
              onValueChange={(hideStillWorkingNotices) => edit({ hideStillWorkingNotices })}
            />
            <SettingsRow
              label={t("settings.patterns")}
              hint={t("settings.patternsHint")}
              error={invalid.length ? t("settings.invalidPatterns", { patterns: invalid.join(", ") }) : null}
            >
              <TextInput
                multiline
                editable={!locked}
                autoCapitalize="none"
                autoCorrect={false}
                value={patternsText ?? values.hiddenMessagePatterns.join("\n")}
                onChangeText={(text) => {
                  setPatternsText(text);
                  edit({ hiddenMessagePatterns: toLines(text) });
                }}
                style={{
                  color: theme.colors.foreground,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  borderRadius: 8,
                  padding: 8,
                  minHeight: 80,
                  fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
                }}
              />
            </SettingsRow>
          </SettingsCard>
        </SettingsSection>
        <SettingsSection title={t("settings.pullRequests")}>
          <SettingsCard>
            <SettingsInput
              label={t("settings.prRefresh")}
              hint={t("settings.prRefreshHint")}
              initialValue={String(values.prRefreshMinutes)}
              disabled={locked}
              onChangeText={(text) => edit({ prRefreshMinutes: toMinutes(text) })}
            />
          </SettingsCard>
        </SettingsSection>
        <SettingsCard>
          <SettingsAction
            label={saved ? t("settings.saved") : ""}
            error={settings.saveError}
            actionLabel={t("settings.save")}
            disabled={!draft || settings.saving}
            onPress={() => void save()}
          />
        </SettingsCard>
      </View>
    );
  };
}
