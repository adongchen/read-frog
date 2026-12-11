import type { ProviderCycleDirection, ProviderCycleFeature } from "@/utils/providers/provider-cycle"
import { useAtomValue, useSetAtom } from "jotai"
import {
  buildProviderCycleShortcutUpdate,
  getProviderCycleShortcut,
} from "@/types/config/provider-cycle-shortcuts"
import { configAtom, writeConfigAtom } from "@/utils/atoms/config"
import { i18n } from "@/utils/i18n"
import { ShortcutConfigItem } from "./shortcut-config-item"

interface ProviderCycleShortcutRow {
  id: string
  feature: ProviderCycleFeature
  direction: ProviderCycleDirection
  titleKey:
    | "options.shortcuts.providerCycle.pageTranslationPrevious.title"
    | "options.shortcuts.providerCycle.pageTranslationNext.title"
    | "options.shortcuts.providerCycle.videoSubtitlesPrevious.title"
    | "options.shortcuts.providerCycle.videoSubtitlesNext.title"
  descriptionKey:
    | "options.shortcuts.providerCycle.pageTranslationPrevious.description"
    | "options.shortcuts.providerCycle.pageTranslationNext.description"
    | "options.shortcuts.providerCycle.videoSubtitlesPrevious.description"
    | "options.shortcuts.providerCycle.videoSubtitlesNext.description"
}

export const PROVIDER_CYCLE_SHORTCUT_ROWS: readonly ProviderCycleShortcutRow[] = [
  {
    id: "page-translation-previous-provider-shortcut",
    feature: "pageTranslation",
    direction: "previous",
    titleKey: "options.shortcuts.providerCycle.pageTranslationPrevious.title",
    descriptionKey: "options.shortcuts.providerCycle.pageTranslationPrevious.description",
  },
  {
    id: "page-translation-next-provider-shortcut",
    feature: "pageTranslation",
    direction: "next",
    titleKey: "options.shortcuts.providerCycle.pageTranslationNext.title",
    descriptionKey: "options.shortcuts.providerCycle.pageTranslationNext.description",
  },
  {
    id: "video-subtitles-previous-provider-shortcut",
    feature: "videoSubtitles",
    direction: "previous",
    titleKey: "options.shortcuts.providerCycle.videoSubtitlesPrevious.title",
    descriptionKey: "options.shortcuts.providerCycle.videoSubtitlesPrevious.description",
  },
  {
    id: "video-subtitles-next-provider-shortcut",
    feature: "videoSubtitles",
    direction: "next",
    titleKey: "options.shortcuts.providerCycle.videoSubtitlesNext.title",
    descriptionKey: "options.shortcuts.providerCycle.videoSubtitlesNext.description",
  },
] as const

export function ProviderCycleShortcuts() {
  const config = useAtomValue(configAtom)
  const writeConfig = useSetAtom(writeConfigAtom)

  return (
    <>
      {PROVIDER_CYCLE_SHORTCUT_ROWS.map((row) => (
        <ShortcutConfigItem
          key={row.id}
          id={row.id}
          title={i18n.t(row.titleKey)}
          description={i18n.t(row.descriptionKey)}
          feature={row.feature}
          shortcut={getProviderCycleShortcut(config, row.feature, row.direction)}
          onChange={(nextShortcut) => {
            void writeConfig((current) => ({
              providerCycleShortcuts: buildProviderCycleShortcutUpdate(
                current.providerCycleShortcuts,
                row.feature,
                row.direction,
                nextShortcut,
              ),
            }))
          }}
        />
      ))}
    </>
  )
}
