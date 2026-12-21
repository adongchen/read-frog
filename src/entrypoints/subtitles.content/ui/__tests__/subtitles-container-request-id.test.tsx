// @vitest-environment jsdom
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

// `useAiSubtitlesWaitMessage` takes precedence over the display atom's message
// and carries its own request id, so a retry in flight draws its own state.
describe("SubtitlesContainer's state message", () => {
  it("forwards the display state's request id to the state message", () => {
    render(<SubtitlesContainer />)

    expect(screen.getByTestId("state-message")).toHaveAttribute("data-request-id", "req-123")
  })
})
