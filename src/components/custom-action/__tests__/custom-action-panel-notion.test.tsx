// @vitest-environment jsdom
import type { ReactNode } from "react"
import type { CustomActionRequest } from "../atoms"
import { render, screen } from "@testing-library/react"
import { atom, createStore, Provider } from "jotai"
import { describe, expect, it, vi } from "vitest"
import { ANALYTICS_SURFACE } from "@/types/analytics"
import { configAtom } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { BUILT_IN_DICTIONARY_ACTION_ID } from "@/utils/constants/custom-action"
import { DOCUMENT_PAGE_SOURCE } from "@/utils/page-source"
import { CustomActionPanel } from "../custom-action-panel"

vi.mock("@/components/llm-providers/use-built-in-ai-models", () => ({
  useBuiltInAiModels: () => ({ models: [] }),
}))

vi.mock("@/components/llm-providers/use-hosted-ai-provider-options", () => ({
  useHostedAiProviderOptions: () => [],
}))

vi.mock("@/components/ui/selection-popover/selection-toolbar-footer-content", () => ({
  SelectionToolbarFooterContent: ({ children }: { children?: ReactNode }) => (
    <div data-testid="footer">{children}</div>
  ),
  SelectionToolbarProviderSelect: () => null,
}))

vi.mock("../custom-action-tool-button", () => ({
  CustomActionToolButton: () => null,
}))

vi.mock("../save-to-notion-button", () => ({
  SaveToNotionButton: ({ action }: { action: { id: string } }) => (
    <button type="button" data-testid="save-to-notion-button" data-action-id={action.id}>
      Save to Notion
    </button>
  ),
}))

vi.mock("../save-to-notebase-button", () => ({
  SaveToNotebaseButton: () => <button type="button" data-testid="save-to-notebase-button" />,
}))

vi.mock("../use-custom-action-execution", () => ({
  useCustomActionWebPageContext: () => null,
  buildCustomActionExecutionPlan: () => ({ executionContext: null, error: null }),
  useCustomActionExecution: () => ({
    result: { summary: "ok" },
    thinking: null,
    error: null,
    isRunning: false,
  }),
}))

describe("CustomActionPanel custom Notion seam", () => {
  // Guards against upstream merges restoring SaveToNotebaseButton over the personal Notion button.
  it("renders SaveToNotionButton instead of SaveToNotebaseButton in Footer", () => {
    const requestAtom = atom<CustomActionRequest | null>({
      actionId: BUILT_IN_DICTIONARY_ACTION_ID,
      selectionText: "hello",
      cleanSelection: "hello",
      contextText: "hello world",
      page: DOCUMENT_PAGE_SOURCE,
      surface: ANALYTICS_SURFACE.SELECTION_TOOLBAR,
      noteOrigin: null,
      readAloud: { key: "1", text: "hello", origin: {} },
      sessionKey: 1,
      rerunNonce: 0,
    })

    const store = createStore()
    store.set(configAtom, structuredClone(DEFAULT_CONFIG))

    render(
      <Provider store={store}>
        <CustomActionPanel.Root requestAtom={requestAtom}>
          <CustomActionPanel.Footer />
        </CustomActionPanel.Root>
      </Provider>,
    )

    expect(screen.getByTestId("save-to-notion-button")).toHaveAttribute(
      "data-action-id",
      BUILT_IN_DICTIONARY_ACTION_ID,
    )
    expect(screen.queryByTestId("save-to-notebase-button")).toBeNull()
  })
})
