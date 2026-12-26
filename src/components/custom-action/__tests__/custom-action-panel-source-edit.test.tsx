// @vitest-environment jsdom
import type { ReactNode } from "react"
import type { CustomActionRequest } from "../atoms"
import type { Config } from "@/types/config/config"
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { ANALYTICS_SURFACE } from "@/types/analytics"
import { configAtom } from "@/utils/atoms/config"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import { DOCUMENT_PAGE_SOURCE } from "@/utils/page-source"
import { customActionRequestAtom } from "../atoms"
import { CustomActionPanel } from "../custom-action-panel"

const ANSWER = {
  Term: "桜",
  Sentence: "【桜】が咲いた。",
  "Term in Sentence": '[{"text":"桜"}]',
}

interface ExecutionMock {
  error: { title: string; description: string } | null
  isRunning: boolean
  result: Record<string, unknown> | null
  thinking: null
}

const mocks = vi.hoisted(() => {
  const execution: ExecutionMock = { error: null, isRunning: false, result: null, thinking: null }
  return { execution }
})

vi.mock("@/components/ui/selection-popover", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/ui/selection-popover")>()
  return {
    ...actual,
    SelectionPopover: {
      ...actual.SelectionPopover,
      Body: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    },
  }
})
vi.mock("@/components/ui/selection-popover/selection-toolbar-footer-content", () => ({
  SelectionToolbarFooterContent: ({
    children,
    onRegenerate,
    regenerateClassName,
  }: {
    children?: ReactNode
    onRegenerate: () => void
    regenerateClassName?: string
  }) => (
    <div>
      {children}
      <button
        type="button"
        data-highlighted={regenerateClassName ? "" : undefined}
        onClick={onRegenerate}
      >
        Regenerate
      </button>
    </div>
  ),
  SelectionToolbarProviderSelect: () => null,
}))
vi.mock("../custom-action-tool-button", () => ({
  CustomActionToolButton: () => null,
}))
vi.mock("@/utils/message", () => ({
  sendMessage: vi.fn<() => Promise<undefined>>(async () => undefined),
}))
vi.mock("@/utils/auth/auth-client", () => ({
  authClient: { useSession: () => ({ data: null, isPending: false }) },
}))
vi.mock("@/components/llm-providers/use-hosted-ai-provider-options", () => ({
  useHostedAiProviderOptions: (_capability: string, providers: unknown[]) => providers,
}))
vi.mock("@/components/llm-providers/use-built-in-ai-models", () => ({
  useBuiltInAiModels: () => ({ models: [], isLive: false }),
}))
vi.mock("@/utils/custom-action-execution", () => ({
  buildCustomActionExecutionPlan: () => ({ executionContext: {}, error: null }),
}))
vi.mock("../use-custom-action-execution", () => ({
  useCustomActionExecution: () => mocks.execution,
  useCustomActionWebPageContext: () => null,
}))
// The card itself is the layout engine's; here it only shows what it was
// given, and its source text's edit controls (tested in source-text-edit).
vi.mock("../custom-action-content", () => ({
  CustomActionContent: ({
    value,
    sourceEdit,
    noteEditor,
  }: {
    value: Record<string, unknown> | null
    sourceEdit: {
      text: string | null
      editing: boolean
      setEditing: (editing: boolean) => void
      setTyped: (text: string) => void
      commit: (text: string) => void
    }
    noteEditor?: ReactNode
  }) => (
    <>
      <output data-testid="source">{sourceEdit.text}</output>
      <output data-testid="source-editing">{String(sourceEdit.editing)}</output>
      <button type="button" onClick={() => sourceEdit.setEditing(true)}>
        edit-source
      </button>
      <button type="button" onClick={() => sourceEdit.setTyped("さくら")}>
        type-source
      </button>
      <button type="button" onClick={() => sourceEdit.commit("さくら")}>
        confirm-source
      </button>
      <output data-testid="card">{JSON.stringify(value)}</output>
      {noteEditor}
    </>
  ),
}))

const action: SelectionToolbarCustomAction = {
  id: "japanese",
  name: "Japanese",
  enabled: true,
  icon: "tabler:book-2",
  providerId: "provider",
  systemPrompt: "",
  prompt: "",
  outputSchema: [
    { id: "term", name: "Term", type: "string", description: "" },
    { id: "sentence", name: "Sentence", type: "string", description: "" },
    { id: "term-in-sentence", name: "Term in Sentence", type: "string", description: "" },
  ],
}

const request: CustomActionRequest = {
  actionId: action.id,
  selectionText: "桜",
  cleanSelection: "桜",
  contextText: "",
  page: DOCUMENT_PAGE_SOURCE,
  surface: ANALYTICS_SURFACE.SELECTION_TOOLBAR,
  noteOrigin: null,
  readAloud: { key: "selection:1", text: "桜", origin: {} },
  sessionKey: 1,
  rerunNonce: 0,
}

async function renderPanel(panelAction: SelectionToolbarCustomAction = action) {
  const config: Config = structuredClone(DEFAULT_CONFIG)
  config.selectionToolbar.customActions = [panelAction]
  await fakeBrowser.storage.local.set({ [CONFIG_STORAGE_KEY]: config })
  const store = createStore()
  store.set(configAtom, config)
  store.set(customActionRequestAtom, request)
  const view = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Provider store={store}>
        <CustomActionPanel.Root>
          <CustomActionPanel.Body />
          <CustomActionPanel.Footer />
        </CustomActionPanel.Root>
      </Provider>
    </QueryClientProvider>,
  )
  return { ...view, store }
}

function shownCard() {
  return JSON.parse(screen.getByTestId("card").textContent ?? "null")
}

// The card's source-text fix, which the footer still feeds into Regenerate.
// The footer's save button and note editor are upstream's; the tests here only
// cover the selected text.
describe("fixing the selected text", () => {
  beforeEach(() => {
    mocks.execution.error = null
    mocks.execution.isRunning = false
    mocks.execution.result = ANSWER
  })

  afterEach(() => {
    cleanup()
    fakeBrowser.reset()
  })

  function regenerateButton() {
    return screen.getByRole("button", { name: "Regenerate" })
  }

  it("shows a confirmed fix and highlights Regenerate, without running again", async () => {
    const { store } = await renderPanel()

    fireEvent.click(screen.getByRole("button", { name: "edit-source" }))
    expect(screen.getByTestId("source-editing").textContent).toBe("true")
    fireEvent.click(screen.getByRole("button", { name: "confirm-source" }))

    expect(screen.getByTestId("source").textContent).toBe("さくら")
    expect(screen.getByTestId("source-editing").textContent).toBe("false")
    expect(regenerateButton()).toHaveAttribute("data-highlighted")
    // The request, what the answer was made from, is as it was: nothing ran.
    expect(store.get(customActionRequestAtom)).toBe(request)
    expect(shownCard()).toEqual(ANSWER)
  })

  it("runs Regenerate on the fix", async () => {
    const { store } = await renderPanel()
    fireEvent.click(screen.getByRole("button", { name: "confirm-source" }))

    fireEvent.click(regenerateButton())

    expect(store.get(customActionRequestAtom)).toEqual({
      ...request,
      selectionText: "さくら",
      cleanSelection: "さくら",
      rerunNonce: 1,
    })
    expect(screen.getByTestId("source").textContent).toBe("さくら")
    expect(regenerateButton()).not.toHaveAttribute("data-highlighted")
  })

  it("runs Regenerate on what the open editor holds", async () => {
    const { store } = await renderPanel()
    fireEvent.click(screen.getByRole("button", { name: "edit-source" }))
    fireEvent.click(screen.getByRole("button", { name: "type-source" }))
    expect(regenerateButton()).toHaveAttribute("data-highlighted")

    fireEvent.click(regenerateButton())

    expect(store.get(customActionRequestAtom)).toEqual({
      ...request,
      selectionText: "さくら",
      cleanSelection: "さくら",
      rerunNonce: 1,
    })
  })

  it("runs Regenerate on the selection when nothing was fixed", async () => {
    const { store } = await renderPanel()

    fireEvent.click(regenerateButton())

    expect(store.get(customActionRequestAtom)).toEqual({ ...request, rerunNonce: 1 })
  })

  it("drops the fix for a new selection", async () => {
    const { store } = await renderPanel()
    fireEvent.click(screen.getByRole("button", { name: "confirm-source" }))

    act(() => {
      store.set(customActionRequestAtom, {
        ...request,
        selectionText: "梅",
        cleanSelection: "梅",
        sessionKey: 2,
      })
    })

    expect(screen.getByTestId("source").textContent).toBe("梅")
    expect(regenerateButton()).not.toHaveAttribute("data-highlighted")
  })
})
