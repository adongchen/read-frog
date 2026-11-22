import type { Config } from "@/types/config/config"
import type { HostedAiStatus } from "@/utils/hosted-ai/types"
import type { ProviderSelectorOption } from "@/utils/providers/provider-display"
import type { BuiltInAiModelList } from "@/utils/providers/provider-registry"
import { isLLMProviderConfig, isPureTranslateProviderConfig } from "@/types/config/provider"
import { FEATURE_PROVIDER_DEFS } from "@/utils/constants/feature-providers"
import { getHostedAiModelsFromStatus } from "@/utils/hosted-ai/models"
import { getHostedAiTierStatus } from "@/utils/hosted-ai/status"
import {
  getHostedFeatureForCapability,
  isDurablyUnusableTier,
} from "@/utils/providers/provider-availability"
import { isSystemProviderSelectorItem } from "@/utils/providers/provider-display"
import { getSelectableProvidersForCapability } from "@/utils/providers/provider-registry"
import { providerSupportsTranslationOnlyMode } from "@/utils/providers/translation-only-gate"

export type ProviderCycleFeature = "pageTranslation" | "videoSubtitles"
export type ProviderCycleDirection = "previous" | "next"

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
      disabled: isDurablyUnusableTier(tierStatus),
    }
  })

  return orderLikePopup(withPopupAvailability)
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
    if (!isSystemProviderSelectorItem(provider) || provider.disabled !== true) {
      return provider
    }
  }

  return null
}
