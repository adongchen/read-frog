import type { HotkeyChord } from "@tanstack/hotkeys"
import type { Config } from "@/types/config/config"
import type { ProviderCycleDirection, ProviderCycleFeature } from "@/utils/providers/provider-cycle"
import { HotkeyManager } from "@tanstack/hotkeys"
import { storage } from "#imports"
import { getProviderCycleShortcut } from "@/types/config/provider-cycle-shortcuts"
import { parseConfig } from "@/utils/config/repair"
import { getLocalConfig } from "@/utils/config/storage"
import { CONFIG_STORAGE_KEY } from "@/utils/constants/config"
import { SELECTION_SHORTCUT_CLAIMED_EVENT } from "@/utils/constants/selection"
import { providerCycleOverlayStore } from "@/utils/content-runtime/provider-cycle-overlay"
import { isFeatureOn } from "@/utils/features"
import { createLogger } from "@/utils/logging/logger"
import { sendMessage } from "@/utils/message"
import { isShortcutEmpty, isValidShortcut } from "@/utils/shortcut"

const log = createLogger("content-runtime/host/bind-provider-cycle-shortcuts")

const PROVIDER_CYCLE_SLOTS: ReadonlyArray<{
  feature: ProviderCycleFeature
  direction: ProviderCycleDirection
}> = [
  { feature: "pageTranslation", direction: "previous" },
  { feature: "pageTranslation", direction: "next" },
  { feature: "videoSubtitles", direction: "previous" },
  { feature: "videoSubtitles", direction: "next" },
]

interface HotkeyRegistration {
  unregister: () => void
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Cheaply fingerprints only the fields that affect hotkey registration so provider switches
 * (which write `local:config` during the 100ms overlay entrance) skip Zod parsing and rebinding.
 */
function getHotkeyBindingFingerprint(raw: unknown): string {
  if (!isRecord(raw)) return "null"

  const pageEnabled = isRecord(raw.pageTranslation) ? raw.pageTranslation.enabled : undefined
  const subtitlesEnabled = isRecord(raw.videoSubtitles) ? raw.videoSubtitles.enabled : undefined
  const shortcuts = isRecord(raw.providerCycleShortcuts) ? raw.providerCycleShortcuts : undefined
  const pageShortcuts = isRecord(shortcuts?.pageTranslation) ? shortcuts.pageTranslation : undefined
  const subtitlesShortcuts = isRecord(shortcuts?.videoSubtitles)
    ? shortcuts.videoSubtitles
    : undefined

  return JSON.stringify([
    pageEnabled,
    subtitlesEnabled,
    pageShortcuts?.previous,
    pageShortcuts?.next,
    subtitlesShortcuts?.previous,
    subtitlesShortcuts?.next,
  ])
}

/**
 * Registers in-page hotkeys for cycling page translation and video subtitle providers.
 * Watches local config so edits on the Shortcuts options page apply immediately without reload.
 */
export async function bindProviderCycleShortcuts(): Promise<() => void> {
  if (window !== window.top) {
    return () => {}
  }

  let registrations: HotkeyRegistration[] = []
  let requestSeq = 0
  let disposed = false
  let lastFingerprint: string | null = null

  const clearRegistrations = () => {
    for (const registration of registrations) {
      registration.unregister()
    }
    registrations = []
  }

  const applyConfig = (config: Config | null) => {
    clearRegistrations()
    if (disposed || !config) return

    const manager = HotkeyManager.getInstance()
    const seen = new Set<string>()

    for (const { feature, direction } of PROVIDER_CYCLE_SLOTS) {
      if (!isFeatureOn(config, feature)) continue

      const shortcut = getProviderCycleShortcut(config, feature, direction)
      if (isShortcutEmpty(shortcut) || !isValidShortcut(shortcut)) continue

      const dedupeKey = shortcut.toLowerCase()
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)

      const registration = manager.register(
        shortcut as HotkeyChord,
        () => {
          window.dispatchEvent(new Event(SELECTION_SHORTCUT_CLAIMED_EVENT))
          const seq = ++requestSeq
          void sendMessage("cycleFeatureProvider", { feature, direction })
            .then((payload) => {
              if (disposed || seq !== requestSeq || !payload) return
              providerCycleOverlayStore.show(payload)
            })
            .catch((error) => {
              log.error("Failed to cycle feature provider", { feature, direction, error })
            })
        },
        {
          ignoreInputs: true,
          preventDefault: true,
          stopPropagation: true,
        },
      )

      registrations.push(registration)
    }
  }

  const initialConfig = await getLocalConfig()
  lastFingerprint = getHotkeyBindingFingerprint(initialConfig)
  applyConfig(initialConfig)

  const unwatch = storage.watch<Config>(`local:${CONFIG_STORAGE_KEY}`, (raw) => {
    if (disposed) return
    const nextFingerprint = getHotkeyBindingFingerprint(raw)
    if (nextFingerprint === lastFingerprint) return
    lastFingerprint = nextFingerprint

    if (raw === null) {
      applyConfig(null)
      return
    }
    applyConfig(parseConfig(raw).config)
  })

  return () => {
    disposed = true
    unwatch()
    clearRegistrations()
    providerCycleOverlayStore.close()
  }
}
