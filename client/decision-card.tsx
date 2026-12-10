import type { PluginTheme } from "@getpaseo/plugin";
import { useTranslation } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Text, View } from "react-native";
import type { Decision } from "../shared/items";
import { elapsed } from "./format";
import { messages } from "./i18n";
import { Button, Card, Link, Muted } from "./ui";

/**
 * One pending decision: compact by default (question, recommendation, answer buttons), with the
 * context and each option's details and trade-offs behind "Show details".
 */
export function DecisionCard({
  theme,
  decision,
  onAnswer,
}: {
  theme: PluginTheme;
  decision: Decision;
  /** Resolves true once the answer reached the agent. */
  onAnswer(answer: string): Promise<boolean>;
}) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  const [draft, setDraft] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  // After a delivered answer, never offer to answer again, even if removing the card failed.
  const [sent, setSent] = useState(false);
  const recommended = decision.recommendation.option;

  async function answer(text: string) {
    if (pending || sent || !text.trim()) return;
    setPending(true);
    try {
      setSent(await onAnswer(text.trim()));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card theme={theme} warn>
      <Text style={{ color: c.foreground, fontWeight: "600" }}>{decision.question}</Text>
      <Muted theme={theme}>{[decision.scope, t("waitingFor", { age: elapsed(decision.createdAt) })].filter(Boolean).join(" · ")}</Muted>
      <Text style={{ color: c.foreground, fontSize: 13, marginTop: 4 }}>
        <Text style={{ color: c.statusWarning }}>★ {t("recommend", { option: recommended })}</Text> {decision.recommendation.reason}
      </Text>

      {open ? (
        <View style={{ gap: 8, marginTop: 6 }}>
          <View>
            <Muted theme={theme}>{t("context")}</Muted>
            <Text style={{ color: c.foreground, fontSize: 13 }}>{decision.context}</Text>
          </View>
          {decision.options.map((option) => {
            const isRecommended = option.label === recommended;
            return (
              <View
                key={option.label}
                style={{ borderLeftWidth: 2, borderLeftColor: isRecommended ? c.statusWarning : c.border, paddingLeft: 8 }}
              >
                <Text style={{ color: c.foreground, fontSize: 13, fontWeight: "600" }}>
                  {isRecommended ? `★ ${option.label}` : option.label}
                </Text>
                <Text style={{ color: c.foreground, fontSize: 13 }}>{option.details}</Text>
                <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{t("tradeoffs", { text: option.tradeoffs })}</Text>
              </View>
            );
          })}
        </View>
      ) : null}
      <Link theme={theme} label={open ? t("hideDetails") : t("showDetails")} onPress={() => setOpen(!open)} />

      {sent ? (
        <Muted theme={theme}>{t("answerSent")}</Muted>
      ) : draft === null ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
          {decision.options.map((option) => (
            <Button
              key={option.label}
              theme={theme}
              label={option.label}
              primary={option.label === recommended}
              disabled={pending}
              onPress={() => void answer(option.label)}
            />
          ))}
          <Button theme={theme} label={t("reply")} disabled={pending} onPress={() => setDraft("")} />
        </View>
      ) : (
        <View style={{ gap: 6, marginTop: 4 }}>
          <TextInput
            autoFocus
            multiline
            value={draft}
            onChangeText={setDraft}
            placeholder={t("replyPlaceholder")}
            placeholderTextColor={c.foregroundMuted}
            style={{ color: c.foreground, borderWidth: 1, borderColor: c.border, borderRadius: 8, padding: 8, minHeight: 60 }}
          />
          <View style={{ flexDirection: "row", gap: 6 }}>
            <Button theme={theme} label={t("send")} primary disabled={pending || !draft.trim()} onPress={() => void answer(draft)} />
            <Button theme={theme} label={t("cancel")} disabled={pending} onPress={() => setDraft(null)} />
          </View>
        </View>
      )}
    </Card>
  );
}
