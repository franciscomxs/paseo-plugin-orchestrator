import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const settingsDefinition = defineSettings({
  id: "orchestrator",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Workspaces whose name starts with this text are orchestrators. Case-insensitive. */
    workspacePrefix: z.string().default("[ORQ]"),
    /** Hide Paseo's "Agent … ended its turn but is still working" notices. */
    hideStillWorkingNotices: z.boolean().default(true),
    /** Regular expressions; assistant messages matching any of them are hidden. */
    hiddenMessagePatterns: z.array(z.string()).default([]),
    /** Minutes between GitHub checks of tracked pull requests; 0 turns checks off. */
    prRefreshMinutes: z.number().int().min(0).max(1440).default(5),
  }),
});

export type Settings = z.output<typeof settingsDefinition.schema>;

export const defaultSettings: Settings = settingsDefinition.schema.parse({});

export function isOrchestratorWorkspace(name: string | null | undefined, prefix: string): boolean {
  const wanted = prefix.trim().toLowerCase();
  return wanted.length > 0 && (name ?? "").trim().toLowerCase().startsWith(wanted);
}

export function isStillWorkingNotice(text: string): boolean {
  return /^Agent \S+ \(.*\) ended its turn but is still working/.test(text);
}

/** Compiles the user's patterns, skipping invalid ones so a typo never breaks the timeline. */
export function compilePatterns(patterns: readonly string[]): RegExp[] {
  return patterns.flatMap((source) => {
    if (!source.trim()) return [];
    try {
      return [new RegExp(source)];
    } catch {
      return [];
    }
  });
}

export function invalidPatterns(patterns: readonly string[]): string[] {
  return patterns.filter((source) => source.trim() && compilePatterns([source]).length === 0);
}
