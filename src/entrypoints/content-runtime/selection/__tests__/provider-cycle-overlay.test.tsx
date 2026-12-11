// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { providerCycleOverlayStore } from "@/utils/content-runtime/provider-cycle-overlay"
import { sendMessage } from "@/utils/message"
import { ProviderCycleOverlay } from "../provider-cycle-overlay"

vi.mock("@/utils/message", () => ({
  sendMessage: vi.fn<() => Promise<null>>(() => Promise.resolve(null)),
}))

vi.mock("@/components/providers/theme-provider", () => ({
  useTheme: () => ({ theme: "light" as const }),
}))

const SAMPLE_PAYLOAD = {
  feature: "pageTranslation" as const,
  selectedProviderId: "google-translate-default",
  options: [
    {
      kind: "system" as const,
      id: "rf-gemini",
      name: "Gemini 2.5 Flash",
      group: "builtIn" as const,
      vendor: "google",
    },
    {
      kind: "local" as const,
      id: "google-translate-default",
      name: "Google Translate",
      group: "machine" as const,
      provider: "google-translate" as const,
    },
    {
      kind: "local" as const,
      id: "openai-custom",
      name: "My OpenAI",
      group: "llm" as const,
      provider: "openai" as const,
    },
  ],
}

describe("ProviderCycleOverlay", () => {
  let portalContainer: HTMLDivElement

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    providerCycleOverlayStore.reset()
    portalContainer = document.createElement("div")
    document.body.appendChild(portalContainer)
  })

  afterEach(() => {
    cleanup()
    providerCycleOverlayStore.reset()
    portalContainer.remove()
    vi.useRealTimers()
  })

  it("renders selectable provider options without header/close chrome and auto-closes after 1500ms", () => {
    render(<ProviderCycleOverlay portalContainer={portalContainer} />)

    act(() => {
      providerCycleOverlayStore.show(SAMPLE_PAYLOAD)
    })

    const options = screen.getAllByRole("option")
    expect(options).toHaveLength(3)
    expect(options[0]?.textContent).toBe("Gemini 2.5 Flash")
    expect(options[1]?.textContent).toBe("Google Translate")
    expect(options[2]?.textContent).toBe("My OpenAI")
    expect(options[1]?.getAttribute("aria-selected")).toBe("true")
    expect(screen.queryByRole("button", { name: /close/i })).toBeNull()

    act(() => {
      vi.advanceTimersByTime(1400)
    })
    expect(providerCycleOverlayStore.getSnapshot().open).toBe(true)

    act(() => {
      vi.advanceTimersByTime(150)
    })
    expect(providerCycleOverlayStore.getSnapshot().open).toBe(false)
  })

  it("pauses auto-close on hover and resumes on leave", () => {
    render(<ProviderCycleOverlay portalContainer={portalContainer} />)

    act(() => {
      providerCycleOverlayStore.show(SAMPLE_PAYLOAD)
    })

    const overlay = portalContainer.querySelector('[data-slot="provider-cycle-overlay"]')!
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    fireEvent.mouseEnter(overlay)

    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(providerCycleOverlayStore.getSnapshot().open).toBe(true)

    fireEvent.mouseLeave(overlay)
    act(() => {
      vi.advanceTimersByTime(550)
    })
    expect(providerCycleOverlayStore.getSnapshot().open).toBe(false)
  })

  it("closes on Enter/Escape without intercepting bare ArrowUp/ArrowDown", () => {
    render(<ProviderCycleOverlay portalContainer={portalContainer} />)

    act(() => {
      providerCycleOverlayStore.show(SAMPLE_PAYLOAD)
    })

    const arrowEvent = new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true })
    window.dispatchEvent(arrowEvent)
    expect(arrowEvent.defaultPrevented).toBe(false)
    expect(providerCycleOverlayStore.getSnapshot().open).toBe(true)

    const enterEvent = new KeyboardEvent("keydown", { key: "Enter", cancelable: true })
    act(() => {
      window.dispatchEvent(enterEvent)
    })
    expect(enterEvent.defaultPrevented).toBe(true)
    expect(providerCycleOverlayStore.getSnapshot().open).toBe(false)
  })

  it("selects clicked provider via background message and closes overlay", () => {
    render(<ProviderCycleOverlay portalContainer={portalContainer} />)

    act(() => {
      providerCycleOverlayStore.show(SAMPLE_PAYLOAD)
    })

    fireEvent.click(screen.getByRole("option", { name: /My OpenAI/ }))

    expect(sendMessage).toHaveBeenCalledWith("selectFeatureProvider", {
      feature: "pageTranslation",
      providerId: "openai-custom",
    })
    expect(providerCycleOverlayStore.getSnapshot().open).toBe(false)
  })
})
