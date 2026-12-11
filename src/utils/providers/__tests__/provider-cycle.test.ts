import type { ProviderSelectorOption } from "@/utils/providers/provider-display"
import { describe, expect, it } from "vitest"
import { getProviderSelectorGroups } from "@/components/llm-providers/provider-selector"
import {
  buildProviderCycleShortcutUpdate,
  DEFAULT_PROVIDER_CYCLE_SHORTCUTS,
  getProviderCycleShortcut,
} from "@/types/config/provider-cycle-shortcuts"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { FEATURE_PROVIDER_DEFS } from "@/utils/constants/feature-providers"
import { getSelectableProvidersForCapability } from "@/utils/providers/provider-registry"
import {
  findProviderCycleDestination,
  getPopupProviderCycleOptions,
  toProviderCycleOverlayOptions,
} from "../provider-cycle"

function local(id: string): ProviderSelectorOption {
  return { id, name: id } as ProviderSelectorOption
}

function system(id: string, disabled = false): ProviderSelectorOption {
  return {
    kind: "system",
    id,
    name: id,
    model: id,
    logo: () => "",
    disabled,
  }
}

describe("findProviderCycleDestination", () => {
  it("moves in both directions and wraps around", () => {
    const providers = [local("first"), local("second"), local("third")]

    expect(findProviderCycleDestination(providers, "first", "next")?.id).toBe("second")
    expect(findProviderCycleDestination(providers, "first", "previous")?.id).toBe("third")
    expect(findProviderCycleDestination(providers, "third", "next")?.id).toBe("first")
  })

  it("keeps a disabled current option as the traversal anchor", () => {
    const providers = [local("first"), system("disabled-current", true), local("third")]

    expect(findProviderCycleDestination(providers, "disabled-current", "next")?.id).toBe("third")
    expect(findProviderCycleDestination(providers, "disabled-current", "previous")?.id).toBe(
      "first",
    )
  })

  it("skips disabled destinations", () => {
    const providers = [local("first"), system("disabled", true), local("third")]

    expect(findProviderCycleDestination(providers, "first", "next")?.id).toBe("third")
    expect(findProviderCycleDestination(providers, "third", "previous")?.id).toBe("first")
  })

  it("does nothing when no different selectable option exists", () => {
    expect(findProviderCycleDestination([local("only")], "only", "next")).toBeNull()
    expect(
      findProviderCycleDestination([local("current"), system("disabled", true)], "current", "next"),
    ).toBeNull()
  })

  it("preserves the Popup empty-selection behavior for a missing current option", () => {
    expect(
      findProviderCycleDestination([local("first"), local("second")], "missing", "next"),
    ).toBeNull()
  })
})

describe("getPopupProviderCycleOptions", () => {
  it.each(["pageTranslation", "videoSubtitles"] as const)(
    "keeps the Popup display order for %s",
    (feature) => {
      const popupOrder = getProviderSelectorGroups(
        getSelectableProvidersForCapability(feature, DEFAULT_CONFIG.providersConfig, undefined, [
          FEATURE_PROVIDER_DEFS[feature].getProviderId(DEFAULT_CONFIG),
        ]),
      )
        .flatMap((group) => group.providers)
        .map((provider) => provider.id)

      expect(
        getPopupProviderCycleOptions(DEFAULT_CONFIG, feature, undefined).map((p) => p.id),
      ).toEqual(popupOrder)
    },
  )
})

describe("toProviderCycleOverlayOptions", () => {
  it("filters disabled and unavailable built-in models while preserving selectable groups", () => {
    const options = toProviderCycleOverlayOptions([
      {
        kind: "system",
        id: "built-in-usable",
        name: "Gemini Flash",
        model: "gemini-flash",
        vendor: "google",
        logo: () => "",
        available: true,
        disabled: false,
      },
      {
        kind: "system",
        id: "built-in-locked",
        name: "Locked Ultra",
        model: "ultra",
        vendor: "openai",
        logo: () => "",
        available: true,
        disabled: true,
      },
      {
        kind: "system",
        id: "built-in-down",
        name: "Unavailable Model",
        model: "down",
        vendor: "openai",
        logo: () => "",
        available: false,
        disabled: false,
      },
      {
        id: "google-translate-default",
        name: "Google Translate",
        provider: "google-translate",
        enabled: true,
      },
      {
        id: "openai-custom",
        name: "My OpenAI",
        provider: "openai",
        enabled: true,
      } as ProviderSelectorOption,
    ])

    expect(options).toEqual([
      {
        kind: "system",
        id: "built-in-usable",
        name: "Gemini Flash",
        group: "builtIn",
        vendor: "google",
      },
      {
        kind: "local",
        id: "google-translate-default",
        name: "Google Translate",
        group: "machine",
        provider: "google-translate",
      },
      {
        kind: "local",
        id: "openai-custom",
        name: "My OpenAI",
        group: "llm",
        provider: "openai",
      },
    ])
  })
})

describe("providerCycleShortcuts helpers", () => {
  it("falls back to defaults when missing and honors explicit empty string clears", () => {
    expect(getProviderCycleShortcut(DEFAULT_CONFIG, "pageTranslation", "previous")).toBe(
      DEFAULT_PROVIDER_CYCLE_SHORTCUTS.pageTranslation.previous,
    )
    expect(getProviderCycleShortcut(DEFAULT_CONFIG, "videoSubtitles", "next")).toBe(
      DEFAULT_PROVIDER_CYCLE_SHORTCUTS.videoSubtitles.next,
    )

    const cleared = buildProviderCycleShortcutUpdate(undefined, "pageTranslation", "next", "")
    expect(
      getProviderCycleShortcut({ providerCycleShortcuts: cleared }, "pageTranslation", "next"),
    ).toBe("")
    expect(
      getProviderCycleShortcut({ providerCycleShortcuts: cleared }, "pageTranslation", "previous"),
    ).toBe(DEFAULT_PROVIDER_CYCLE_SHORTCUTS.pageTranslation.previous)
  })
})
