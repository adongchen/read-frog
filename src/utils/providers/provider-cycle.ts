import type { Config } from "@/types/config/config"
import type { ProviderConfig } from "@/types/config/provider"
import type { HostedAiStatus } from "@/utils/hosted-ai/types"
import type { ProviderSelectorOption } from "@/utils/providers/provider-display"
import type { BuiltInAiModelList } from "@/utils/providers/provider-registry"
import { isLLMProviderConfig, isPureTranslateProviderConfig } from "@/types/config/provider"
import { FEATURE_PROVIDER_DEFS } from "@/utils/constants/feature-providers"
import { getHostedAiModelsFromStatus } from "@/utils/hosted-ai/models"
import { getHostedAiTierStatus } from "@/utils/hosted-ai/status"
import {
  getHostedFeatureForCapability,
  isPlanWalledTier,
} from "@/utils/providers/provider-availability"
import { isSystemProviderSelectorItem } from "@/utils/providers/provider-display"
import { getSelectableProvidersForCapability } from "@/utils/providers/provider-registry"
import { providerSupportsTranslationOnlyMode } from "@/utils/providers/translation-only-gate"

export type ProviderCycleFeature = "pageTranslation" | "videoSubtitles"
export type ProviderCycleDirection = "previous" | "next"
export type ProviderCycleOverlayGroup = "builtIn" | "machine" | "llm"

export type ProviderCycleOverlayOption =
  | {
      kind: "system"
      id: string
      name: string
      group: "builtIn"
      vendor?: string | null
    }
  | {
      kind: "local"
      id: string
      name: string
      group: "machine" | "llm"
      provider: ProviderConfig["provider"]
    }

export interface ProviderCycleOverlayPayload {
  feature: ProviderCycleFeature
  selectedProviderId: string
  options: ProviderCycleOverlayOption[]
}

function orderLikePopup(providers: ProviderSelectorOption[]): ProviderSelectorOption[] {
  const builtInProviders = providers.filter(isSystemProviderSelectorItem)
  const pureTranslateProviders = providers.filter(
    (provider) =>
      !isSystemProviderSelectorItem(provider) && isPureTranslateProviderConfig(provider),
  )
  const llmProviders = providers.filter(
    (provider) => !isSystemProviderSelectorItem(provider) && isLLMProviderConfig(provider),
  )

  return [...builtInProviders, ...pureTranslateProviders, ...llmProviders]
}

export function isProviderCycleOptionSelectable(provider: ProviderSelectorOption): boolean {
  if (!isSystemProviderSelectorItem(provider)) {
    return true
  }
  return provider.disabled !== true && provider.available !== false
}

/** Mirrors the provider options and ordering rendered by the Popup selector. */
export function getPopupProviderCycleOptions(
  config: Config,
  feature: ProviderCycleFeature,
  hostedAiStatus: HostedAiStatus | undefined,
  fallbackBuiltInAiModels?: BuiltInAiModelList,
): ProviderSelectorOption[] {
  const currentProviderId = FEATURE_PROVIDER_DEFS[feature].getProviderId(config)
  const builtInAiModels = getHostedAiModelsFromStatus(hostedAiStatus) ?? fallbackBuiltInAiModels
  let providers = getSelectableProvidersForCapability(
    feature,
    config.providersConfig,
    builtInAiModels,
    [currentProviderId],
  )

  if (feature === "pageTranslation" && config.pageTranslation.mode === "translationOnly") {
    providers = providers.filter(
      (provider) =>
        isSystemProviderSelectorItem(provider) ||
        providerSupportsTranslationOnlyMode(provider.provider),
    )
  }

  const hostedFeature = getHostedFeatureForCapability(feature)
  const withPopupAvailability = providers.map((provider) => {
    if (!isSystemProviderSelectorItem(provider) || !hostedFeature || provider.tier === undefined) {
      return provider
    }

    const tierStatus = getHostedAiTierStatus(hostedAiStatus, hostedFeature, provider.tier)
    return {
      ...provider,
      disabled: isPlanWalledTier(tierStatus),
    }
  })

  return orderLikePopup(withPopupAvailability)
}

/** Serializable, selectable-only provider list for the in-page switcher overlay. */
export function toProviderCycleOverlayOptions(
  providers: readonly ProviderSelectorOption[],
): ProviderCycleOverlayOption[] {
  const result: ProviderCycleOverlayOption[] = []

  for (const provider of providers) {
    if (!isProviderCycleOptionSelectable(provider)) continue

    if (isSystemProviderSelectorItem(provider)) {
      result.push({
        kind: "system",
        id: provider.id,
        name: provider.name,
        group: "builtIn",
        vendor: provider.vendor,
      })
      continue
    }

    result.push({
      kind: "local",
      id: provider.id,
      name: provider.name,
      group: isPureTranslateProviderConfig(provider) ? "machine" : "llm",
      provider: provider.provider,
    })
  }

  return result
}

export function findProviderCycleDestination(
  providers: ProviderSelectorOption[],
  currentProviderId: string,
  direction: ProviderCycleDirection,
): ProviderSelectorOption | null {
  const currentIndex = providers.findIndex((provider) => provider.id === currentProviderId)
  if (currentIndex === -1) return null

  const offset = direction === "next" ? 1 : -1
  for (let step = 1; step <= providers.length; step++) {
    const index = (currentIndex + offset * step + providers.length) % providers.length
    const provider = providers[index]!
    if (provider.id === currentProviderId) return null
    if (isProviderCycleOptionSelectable(provider)) {
      return provider
    }
  }

  return null
}
