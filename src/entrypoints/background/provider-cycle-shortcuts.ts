import type { HostedAiStatus } from "@/utils/hosted-ai/types"
import type {
  ProviderCycleDirection,
  ProviderCycleFeature,
  ProviderCycleOverlayPayload,
} from "@/utils/providers/provider-cycle"
import { storage } from "#imports"
import { mergeWithArrayOverwrite } from "@/utils/atoms/config"
import { getLocalConfig, setLocalConfig } from "@/utils/config/storage"
import {
  buildFeatureProviderPatch,
  FEATURE_PROVIDER_DEFS,
} from "@/utils/constants/feature-providers"
import { readStoredHostedAiModels } from "@/utils/hosted-ai/models"
import { createLogger } from "@/utils/logging/logger"
import { onMessage } from "@/utils/message"
import {
  findProviderCycleDestination,
  getPopupProviderCycleOptions,
  toProviderCycleOverlayOptions,
} from "@/utils/providers/provider-cycle"
import { getHostedAiStatus } from "./hosted-ai-status"

const log = createLogger("background/provider-cycle-shortcuts")

// Mirrors hosted-ai-status.ts session cache so hotkeys stay local and never block on network I/O.
const HOSTED_AI_STATUS_CACHE_KEY = "session:hostedAiStatus" as const
const HOSTED_AI_STATUS_TTL_MS = 30_000

interface CachedHostedAiStatus {
  status: HostedAiStatus
  cachedAt: number
}

async function readHostedAiStatusNonBlocking(): Promise<HostedAiStatus | undefined> {
  try {
    const cached = await storage.getItem<CachedHostedAiStatus>(HOSTED_AI_STATUS_CACHE_KEY)
    if (!cached || Date.now() - cached.cachedAt > HOSTED_AI_STATUS_TTL_MS) {
      void getHostedAiStatus()
    }
    return cached?.status
  } catch (error) {
    log.warn("Failed to read cached hosted AI status", { error })
    void getHostedAiStatus()
    return undefined
  }
}

async function loadCycleContext(feature: ProviderCycleFeature) {
  const config = await getLocalConfig()
  if (!config) return null

  const hostedAiStatus = await readHostedAiStatusNonBlocking()
  const storedModels = hostedAiStatus ? null : await readStoredHostedAiModels()
  const providers = getPopupProviderCycleOptions(config, feature, hostedAiStatus, storedModels)
  const overlayOptions = toProviderCycleOverlayOptions(providers)
  const currentProviderId = FEATURE_PROVIDER_DEFS[feature].getProviderId(config)

  return { config, providers, overlayOptions, currentProviderId }
}

async function cycleProvider(
  feature: ProviderCycleFeature,
  direction: ProviderCycleDirection,
): Promise<ProviderCycleOverlayPayload | null> {
  const ctx = await loadCycleContext(feature)
  if (!ctx || ctx.overlayOptions.length === 0) return null

  const destination = findProviderCycleDestination(ctx.providers, ctx.currentProviderId, direction)
  let selectedProviderId = ctx.currentProviderId

  if (destination) {
    const patch = buildFeatureProviderPatch({ [feature]: destination.id })
    await setLocalConfig(mergeWithArrayOverwrite(ctx.config, patch))
    selectedProviderId = destination.id
  }

  return {
    feature,
    selectedProviderId,
    options: ctx.overlayOptions,
  }
}

async function selectProvider(
  feature: ProviderCycleFeature,
  providerId: string,
): Promise<ProviderCycleOverlayPayload | null> {
  const ctx = await loadCycleContext(feature)
  if (!ctx || ctx.overlayOptions.length === 0) return null

  const target = ctx.overlayOptions.find((option) => option.id === providerId)
  if (!target) {
    return {
      feature,
      selectedProviderId: ctx.currentProviderId,
      options: ctx.overlayOptions,
    }
  }

  if (target.id !== ctx.currentProviderId) {
    const patch = buildFeatureProviderPatch({ [feature]: target.id })
    await setLocalConfig(mergeWithArrayOverwrite(ctx.config, patch))
  }

  return {
    feature,
    selectedProviderId: target.id,
    options: ctx.overlayOptions,
  }
}

export function setupProviderCycleShortcuts(): void {
  let queue: Promise<unknown> = Promise.resolve()

  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const task = queue.then(work)
    queue = task.catch((error) => {
      log.error("Failed to switch provider", { error })
    })
    return task
  }

  onMessage("cycleFeatureProvider", ({ data }) =>
    enqueue(() => cycleProvider(data.feature, data.direction)),
  )

  onMessage("selectFeatureProvider", ({ data }) =>
    enqueue(() => selectProvider(data.feature, data.providerId)),
  )
}
