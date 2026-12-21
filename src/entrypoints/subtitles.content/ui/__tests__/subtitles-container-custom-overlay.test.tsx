// @vitest-environment jsdom
import type { ReactNode } from "react"
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { SubtitlesContainer } from "../subtitles-container"

vi.mock("../../atoms", async () => {
  const { atom } = await import("jotai")
  return {
    subtitlesDisplayAtom: atom({
      stateData: { state: "error", message: "boom", requestId: "req-123" },
      isVisible: true,
    }),
    subtitlesShowContentAtom: atom(true),
    subtitlesShowStateAtom: atom("error"),
    aiSubtitlesWaitAtom: atom(null),
  }
})
vi.mock("../../learning/word-lookup-card", () => ({ WordLookupCard: () => null }))
vi.mock("../custom-subtitles-provider", () => ({
  StaticSubtitleOverlayProvider: ({ children }: { children?: ReactNode }) => (
    <div data-testid="static-subtitle-overlay-provider">{children}</div>
  ),
}))
vi.mock("../state-message", () => ({
  StateMessage: ({ requestId }: { requestId?: string }) => (
    <div data-testid="state-message" data-request-id={requestId ?? ""} />
  ),
}))
vi.mock("../subtitles-settings-panel", () => ({ SubtitlesSettingsPanel: () => null }))
vi.mock("../subtitles-ui-context", () => ({
  useSubtitlesUI: () => ({ embedded: false, getVideoElement: () => null }),
}))
vi.mock("../subtitles-view", () => ({
  SubtitlesView: () => <div data-testid="subtitles-view" />,
}))
vi.mock("../use-subtitles-custom-css", () => ({ useSubtitlesCustomCSS: () => {} }))

describe("SubtitlesContainer custom overlay seam", () => {
  // Guards against upstream merges unwrapping StaticSubtitleOverlayProvider or dropping requestId.
  it("wraps SubtitlesView in StaticSubtitleOverlayProvider and forwards StateMessage requestId", () => {
    render(<SubtitlesContainer />)

    const provider = screen.getByTestId("static-subtitle-overlay-provider")
    const view = screen.getByTestId("subtitles-view")
    expect(provider).toContainElement(view)
    expect(screen.getByTestId("state-message")).toHaveAttribute("data-request-id", "req-123")
  })
})
