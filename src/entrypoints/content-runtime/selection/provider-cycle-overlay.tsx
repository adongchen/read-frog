import type { Theme } from "@/types/config/theme"
import type {
  ProviderCycleOverlayGroup,
  ProviderCycleOverlayOption,
} from "@/utils/providers/provider-cycle"
import { IconCheck } from "@tabler/icons-react"
import { memo, use, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"
import { ModelIcon } from "@/components/llm-providers/model-icon"
import ProviderIcon from "@/components/provider-icon"
import { ThemeContext } from "@/components/providers/theme-provider"
import { PROVIDER_ITEMS } from "@/utils/constants/providers"
import {
  SELECTION_CONTENT_OVERLAY_LAYERS,
  SELECTION_CONTENT_OVERLAY_ROOT_ATTRIBUTE,
} from "@/utils/constants/selection-overlay-layers"
import {
  closeProviderCycleOverlay,
  getProviderCycleOverlaySnapshot,
  PROVIDER_CYCLE_OVERLAY_ENTER_MS,
  PROVIDER_CYCLE_OVERLAY_EXIT_MS,
  setProviderCycleOverlayHovered,
  subscribeProviderCycleOverlay,
} from "@/utils/content-runtime/provider-cycle-overlay"
import { i18n } from "@/utils/i18n"
import { createLogger } from "@/utils/logging/logger"
import { sendMessage } from "@/utils/message"
import { cn } from "@/utils/styles/utils"

const log = createLogger("content-runtime/selection/provider-cycle-overlay")

const MOTION_EASE = "cubic-bezier(0.32, 0.72, 0, 1)"
const SELECTION_SLIDE_MS = 110

const GROUP_ORDER: readonly ProviderCycleOverlayGroup[] = ["builtIn", "machine", "llm"]

const GROUP_LABEL_KEYS: Record<
  ProviderCycleOverlayGroup,
  | "translateService.builtInModels"
  | "translateService.normalTranslator"
  | "translateService.llmModels"
> = {
  builtIn: "translateService.builtInModels",
  machine: "translateService.normalTranslator",
  llm: "translateService.llmModels",
}

function OverlayProviderIcon({
  option,
  theme,
}: {
  option: ProviderCycleOverlayOption
  theme: Theme
}) {
  if (option.kind === "system") {
    return <ModelIcon vendor={option.vendor} theme={theme} size="sm" className="shrink-0" />
  }

  return (
    <ProviderIcon
      logo={PROVIDER_ITEMS[option.provider].logo(theme)}
      size="sm"
      className="shrink-0"
    />
  )
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  )
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}

export const ProviderCycleOverlay = memo(function ProviderCycleOverlay({
  portalContainer,
}: {
  portalContainer: HTMLElement
}) {
  const theme = use(ThemeContext)?.theme ?? "light"
  const snapshot = useSyncExternalStore(
    subscribeProviderCycleOverlay,
    getProviderCycleOverlaySnapshot,
    getProviderCycleOverlaySnapshot,
  )
  const indicatorRef = useRef<HTMLDivElement | null>(null)
  const optionRefs = useRef(new Map<string, HTMLButtonElement>())
  const wasOpenRef = useRef(false)

  // Enter / Escape closes immediately without rolling back; bare ↑/↓ continues scrolling the page.
  useEffect(() => {
    if (!snapshot.open) return undefined

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableElement(event.target)) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key !== "Enter" && event.key !== "Escape") return

      event.preventDefault()
      event.stopPropagation()
      closeProviderCycleOverlay()
    }

    window.addEventListener("keydown", handleKeyDown, true)
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true)
    }
  }, [snapshot.open])

  const groups = useMemo(() => {
    if (!snapshot.payload) return []
    return GROUP_ORDER.map((groupKey) => ({
      groupKey,
      labelKey: GROUP_LABEL_KEYS[groupKey],
      options: snapshot.payload!.options.filter((option) => option.group === groupKey),
    })).filter((group) => group.options.length > 0)
  }, [snapshot.payload])

  const payload = snapshot.payload
  const visible = snapshot.open

  // Position the selection highlight directly on the DOM so switching options animates
  // only compositor `transform` without triggering per-frame React renders.
  useLayoutEffect(() => {
    const indicator = indicatorRef.current
    const shouldAnimateSlide = wasOpenRef.current && visible && !prefersReducedMotion()
    wasOpenRef.current = visible

    if (!indicator || !payload) return

    const activeOption = optionRefs.current.get(payload.selectedProviderId)
    if (!activeOption || activeOption.offsetHeight === 0) {
      indicator.style.opacity = "0"
      return
    }

    const nextTransform = `translate3d(0, ${activeOption.offsetTop}px, 0)`
    const nextHeight = `${activeOption.offsetHeight}px`

    if (!shouldAnimateSlide) {
      indicator.style.transition = "none"
      indicator.style.height = nextHeight
      indicator.style.transform = nextTransform
      indicator.style.opacity = "1"
      return
    }

    indicator.style.transition = `transform ${SELECTION_SLIDE_MS}ms ${MOTION_EASE}`
    if (indicator.style.height !== nextHeight) {
      indicator.style.height = nextHeight
    }
    indicator.style.transform = nextTransform
    indicator.style.opacity = "1"
  }, [payload, visible])

  if (!payload || groups.length === 0) {
    return null
  }

  const { feature, selectedProviderId } = payload
  const motionMs = visible ? PROVIDER_CYCLE_OVERLAY_ENTER_MS : PROVIDER_CYCLE_OVERLAY_EXIT_MS

  const handleSelectOption = (providerId: string) => {
    closeProviderCycleOverlay()
    void sendMessage("selectFeatureProvider", { feature, providerId }).catch((error) => {
      log.error("Failed to select feature provider from overlay", { feature, providerId, error })
    })
  }

  return createPortal(
    <div
      data-slot="provider-cycle-overlay"
      data-open={visible ? "true" : "false"}
      inert={!visible}
      aria-hidden={!visible}
      {...{ [SELECTION_CONTENT_OVERLAY_ROOT_ATTRIBUTE]: "" }}
      onMouseEnter={() => setProviderCycleOverlayHovered(true)}
      onMouseLeave={() => setProviderCycleOverlayHovered(false)}
      style={{
        transitionProperty: "transform, opacity, visibility",
        transitionDuration: `${motionMs}ms, ${motionMs}ms, 0ms`,
        transitionTimingFunction: `${MOTION_EASE}, ${MOTION_EASE}, linear`,
        transitionDelay: visible
          ? "0ms, 0ms, 0ms"
          : `0ms, 0ms, ${PROVIDER_CYCLE_OVERLAY_EXIT_MS}ms`,
      }}
      className={cn(
        "notranslate fixed right-4 bottom-4 w-72 rounded-2xl bg-popover p-1.5 font-sans text-popover-foreground antialiased shadow-md ring-1 ring-foreground/10 select-none starting:[transform:translate3d(0,8px,0)] starting:opacity-0",
        SELECTION_CONTENT_OVERLAY_LAYERS.selectionOverlay,
        visible
          ? "pointer-events-auto visible [transform:translate3d(0,0,0)] opacity-100"
          : "pointer-events-none invisible [transform:translate3d(0,8px,0)] opacity-0",
        "motion-reduce:[transform:translate3d(0,0,0)] motion-reduce:starting:[transform:translate3d(0,0,0)]",
      )}
    >
      <div role="listbox" aria-label={feature} className="relative flex flex-col">
        <div
          ref={indicatorRef}
          data-slot="provider-cycle-selection-indicator"
          aria-hidden="true"
          className="pointer-events-none absolute top-0 right-0 left-0 rounded-[10px] bg-secondary opacity-0"
        />
        {groups.map((group, groupIndex) => (
          <div key={group.groupKey} className={cn(groupIndex > 0 && "mt-1")}>
            <div className="px-2 pt-1.5 pb-0.5 text-[11px] font-medium text-muted-foreground">
              {i18n.t(group.labelKey)}
            </div>
            <div className="flex flex-col gap-0.5">
              {group.options.map((option) => {
                const isSelected = option.id === selectedProviderId
                return (
                  <button
                    key={option.id}
                    ref={(node) => {
                      if (node) {
                        optionRefs.current.set(option.id, node)
                      } else {
                        optionRefs.current.delete(option.id)
                      }
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    title={option.name}
                    onClick={() => handleSelectOption(option.id)}
                    className={cn(
                      "relative z-10 flex min-h-8.5 w-full cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-left text-[13px] font-medium text-popover-foreground transition-colors duration-120 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isSelected
                        ? "text-secondary-foreground"
                        : "hover:bg-secondary/70 hover:text-secondary-foreground",
                    )}
                  >
                    <OverlayProviderIcon option={option} theme={theme} />
                    <span className="min-w-0 flex-1 truncate">{option.name}</span>
                    {isSelected && <IconCheck className="size-4 shrink-0" aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>,
    portalContainer,
  )
})
