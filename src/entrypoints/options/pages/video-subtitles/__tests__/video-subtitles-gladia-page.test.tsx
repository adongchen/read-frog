// @vitest-environment jsdom
import type { ReactNode } from "react"
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { VideoSubtitlesPage } from "../index"

vi.mock("../../components/page-layout", () => ({
  PageLayout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}))
vi.mock("../preference", () => ({ PreferenceSection: () => <div data-testid="preference" /> }))
vi.mock("../gladia-config", () => ({
  GladiaConfigSection: () => <div data-testid="gladia-config" />,
}))
vi.mock("../subtitles-style", () => ({ SubtitlesStyleSection: () => null }))
vi.mock("../custom-prompts", () => ({ CustomPromptsSection: () => null }))
vi.mock("../subtitles-queue", () => ({ SubtitlesQueueSection: () => null }))
vi.mock("../cache", () => ({ CacheSection: () => null }))

describe("VideoSubtitlesPage custom Gladia seam", () => {
  // Guards against upstream options page refactors dropping GladiaConfigSection.
  it("renders GladiaConfigSection on the Video Subtitles options page", () => {
    render(<VideoSubtitlesPage />)

    expect(screen.getByTestId("gladia-config")).toBeInTheDocument()
  })
})
