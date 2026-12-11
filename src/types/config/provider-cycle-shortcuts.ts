import type { Config } from "@/types/config/config"
import type { ProviderCycleDirection, ProviderCycleFeature } from "@/utils/providers/provider-cycle"
import { z } from "zod"
import { shortcutSchema } from "./shortcut"

export const DEFAULT_PROVIDER_CYCLE_SHORTCUTS: Record<
  ProviderCycleFeature,
  Record<ProviderCycleDirection, string>
> = {
  pageTranslation: {
    previous: "Alt+ArrowUp",
    next: "Alt+ArrowDown",
  },
  videoSubtitles: {
    previous: "Alt+Shift+ArrowUp",
    next: "Alt+Shift+ArrowDown",
  },
}

const featureProviderCycleShortcutsSchema = z.object({
  // Missing means the default key; empty string means the user cleared it.
  previous: shortcutSchema.optional(),
  next: shortcutSchema.optional(),
})

export const providerCycleShortcutsSchema = z.object({
  pageTranslation: featureProviderCycleShortcutsSchema.optional(),
  videoSubtitles: featureProviderCycleShortcutsSchema.optional(),
})

export type ProviderCycleShortcutsConfig = z.infer<typeof providerCycleShortcutsSchema>

export function getProviderCycleShortcut(
  config: Pick<Config, "providerCycleShortcuts"> | null | undefined,
  feature: ProviderCycleFeature,
  direction: ProviderCycleDirection,
): string {
  const configured = config?.providerCycleShortcuts?.[feature]?.[direction]
  return configured ?? DEFAULT_PROVIDER_CYCLE_SHORTCUTS[feature][direction]
}

export function buildProviderCycleShortcutUpdate(
  current: ProviderCycleShortcutsConfig | undefined,
  feature: ProviderCycleFeature,
  direction: ProviderCycleDirection,
  shortcut: string,
): ProviderCycleShortcutsConfig {
  return {
    ...current,
    [feature]: {
      ...current?.[feature],
      [direction]: shortcut,
    },
  }
}
