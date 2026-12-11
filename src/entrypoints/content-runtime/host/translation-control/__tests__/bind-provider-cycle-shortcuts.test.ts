// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import { HotkeyManager } from "@tanstack/hotkeys"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { storage } from "#imports"
import { getLocalConfig } from "@/utils/config/storage"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { SELECTION_SHORTCUT_CLAIMED_EVENT } from "@/utils/constants/selection"
import { providerCycleOverlayStore } from "@/utils/content-runtime/provider-cycle-overlay"
import { sendMessage } from "@/utils/message"
import { bindProviderCycleShortcuts } from "../bind-provider-cycle-shortcuts"

vi.mock("@/utils/config/storage", () => ({
  getLocalConfig: vi.fn<() => Promise<Config | null>>(),
}))

vi.mock("@/utils/message", () => ({
  sendMessage: vi.fn<() => Promise<unknown>>(),
}))

describe("bindProviderCycleShortcuts", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    providerCycleOverlayStore.reset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    providerCycleOverlayStore.reset()
  })

  it("cycles provider on default Alt+ArrowDown, claims shortcut event, and opens overlay", async () => {
    vi.mocked(getLocalConfig).mockResolvedValue(DEFAULT_CONFIG)
    const payload = {
      feature: "pageTranslation" as const,
      selectedProviderId: "google-translate-default",
      options: [
        {
          kind: "local" as const,
          id: "google-translate-default",
          name: "Google Translate",
          group: "machine" as const,
          provider: "google-translate" as const,
        },
      ],
    }
    vi.mocked(sendMessage).mockResolvedValue(payload)

    const claimedSpy = vi.fn<() => void>()
    window.addEventListener(SELECTION_SHORTCUT_CLAIMED_EVENT, claimedSpy)

    const cleanup = await bindProviderCycleShortcuts()
    try {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          code: "ArrowDown",
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      )

      await vi.waitFor(() => {
        expect(sendMessage).toHaveBeenCalledWith("cycleFeatureProvider", {
          feature: "pageTranslation",
          direction: "next",
        })
        expect(providerCycleOverlayStore.getSnapshot().open).toBe(true)
      })
      expect(claimedSpy).toHaveBeenCalledTimes(1)
    } finally {
      cleanup()
      window.removeEventListener(SELECTION_SHORTCUT_CLAIMED_EVENT, claimedSpy)
    }
  })

  it("rebinds hotkeys live when config changes in storage without page reload", async () => {
    vi.mocked(getLocalConfig).mockResolvedValue(DEFAULT_CONFIG)
    vi.mocked(sendMessage).mockResolvedValue(null)

    let watchCallback: ((raw: Config | null) => void) | null = null
    vi.spyOn(storage, "watch").mockImplementation(((
      _key: unknown,
      cb: (raw: Config | null) => void,
    ) => {
      watchCallback = cb
      return () => {
        watchCallback = null
      }
    }) as typeof storage.watch)

    const cleanup = await bindProviderCycleShortcuts()
    try {
      expect(watchCallback).not.toBeNull()

      const updatedConfig: Config = {
        ...DEFAULT_CONFIG,
        providerCycleShortcuts: {
          pageTranslation: {
            previous: "Alt+K",
            next: "Alt+J",
          },
        },
      }
      watchCallback!(updatedConfig)

      // Old shortcut should no longer fire
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          code: "ArrowDown",
          altKey: true,
          bubbles: true,
        }),
      )
      expect(sendMessage).not.toHaveBeenCalled()

      // New shortcut fires immediately
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "j",
          code: "KeyJ",
          altKey: true,
          bubbles: true,
        }),
      )
      await vi.waitFor(() => {
        expect(sendMessage).toHaveBeenCalledWith("cycleFeatureProvider", {
          feature: "pageTranslation",
          direction: "next",
        })
      })
    } finally {
      cleanup()
    }
  })

  it("skips rebinding when config updates do not change provider-cycle shortcuts or feature flags", async () => {
    vi.mocked(getLocalConfig).mockResolvedValue(DEFAULT_CONFIG)

    let watchCallback: ((raw: Config | null) => void) | null = null
    vi.spyOn(storage, "watch").mockImplementation(((
      _key: unknown,
      cb: (raw: Config | null) => void,
    ) => {
      watchCallback = cb
      return () => {
        watchCallback = null
      }
    }) as typeof storage.watch)

    const registerSpy = vi.spyOn(HotkeyManager.getInstance(), "register")
    const cleanup = await bindProviderCycleShortcuts()
    try {
      const initialRegisterCalls = registerSpy.mock.calls.length
      expect(initialRegisterCalls).toBeGreaterThan(0)

      watchCallback!({
        ...DEFAULT_CONFIG,
        pageTranslation: {
          ...DEFAULT_CONFIG.pageTranslation,
          providerId: "microsoft-translate-default",
        },
      })

      expect(registerSpy).toHaveBeenCalledTimes(initialRegisterCalls)
    } finally {
      cleanup()
    }
  })
})
