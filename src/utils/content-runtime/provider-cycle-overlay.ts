import type { ProviderCycleOverlayPayload } from "@/utils/providers/provider-cycle"

export const PROVIDER_CYCLE_OVERLAY_ENTER_MS = 100
export const PROVIDER_CYCLE_OVERLAY_EXIT_MS = 150
export const PROVIDER_CYCLE_OVERLAY_AUTO_CLOSE_MS = 1500

export interface ProviderCycleOverlayState {
  open: boolean
  payload: ProviderCycleOverlayPayload | null
  revision: number
}

type Listener = () => void

const listeners = new Set<Listener>()

let state: ProviderCycleOverlayState = {
  open: false,
  payload: null,
  revision: 0,
}

let hovered = false
let remainingMs = PROVIDER_CYCLE_OVERLAY_AUTO_CLOSE_MS
let timerStartedAt = 0
let autoCloseTimer: ReturnType<typeof setTimeout> | null = null

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

function clearAutoCloseTimer() {
  if (autoCloseTimer !== null) {
    clearTimeout(autoCloseTimer)
    autoCloseTimer = null
  }
}

function scheduleAutoClose(delayMs: number) {
  clearAutoCloseTimer()
  remainingMs = delayMs
  if (hovered) return
  timerStartedAt = Date.now()
  autoCloseTimer = setTimeout(() => {
    autoCloseTimer = null
    closeProviderCycleOverlay()
  }, delayMs)
}

export function getProviderCycleOverlaySnapshot(): ProviderCycleOverlayState {
  return state
}

export function subscribeProviderCycleOverlay(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function showProviderCycleOverlay(payload: ProviderCycleOverlayPayload): void {
  state = {
    open: true,
    payload,
    revision: state.revision + 1,
  }
  emit()
  scheduleAutoClose(PROVIDER_CYCLE_OVERLAY_AUTO_CLOSE_MS)
}

export function closeProviderCycleOverlay(): void {
  if (!state.open) return
  clearAutoCloseTimer()
  hovered = false
  state = {
    ...state,
    open: false,
  }
  emit()
}

export function setProviderCycleOverlayHovered(nextHovered: boolean): void {
  if (hovered === nextHovered) return
  hovered = nextHovered
  if (!state.open) return

  if (hovered) {
    if (autoCloseTimer !== null) {
      const elapsed = Date.now() - timerStartedAt
      remainingMs = Math.max(0, remainingMs - elapsed)
      clearAutoCloseTimer()
    }
    return
  }

  if (remainingMs <= 0) {
    closeProviderCycleOverlay()
    return
  }
  scheduleAutoClose(remainingMs)
}

export function resetProviderCycleOverlay(): void {
  clearAutoCloseTimer()
  hovered = false
  remainingMs = PROVIDER_CYCLE_OVERLAY_AUTO_CLOSE_MS
  state = {
    open: false,
    payload: null,
    revision: 0,
  }
  emit()
}

export const providerCycleOverlayStore = {
  getSnapshot: getProviderCycleOverlaySnapshot,
  subscribe: subscribeProviderCycleOverlay,
  show: showProviderCycleOverlay,
  close: closeProviderCycleOverlay,
  setHovered: setProviderCycleOverlayHovered,
  reset: resetProviderCycleOverlay,
}
