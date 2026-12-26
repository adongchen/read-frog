import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { storage } from "#imports"
import { configAtom } from "@/utils/atoms/config"
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from "@/utils/constants/config"
import { i18n } from "@/utils/i18n"
import { NOTION_SETTINGS_KEY, type NotionNotesSettings } from "@/utils/notion/connection"
import { saveToCardsOpenAtom } from "../../atoms"
import { ActionEditor, CustomActionEditor } from "../action-editor"
import { SaveToTab } from "../save-to-tab"

const sendMessage = vi.hoisted(() => vi.fn<(name: string, data?: unknown) => Promise<unknown>>())
vi.mock("@/utils/message", () => ({ sendMessage }))

vi.mock(
  "@/hooks/use-maimemo-connected",
  () => import("@/hooks/__tests__/use-maimemo-connected-stub"),
)

vi.mock("../anki-destination-settings", () => ({ AnkiDestinationSettings: () => null }))
vi.mock("../maimemo-destination-settings", () => ({ MaimemoDestinationSettings: () => null }))

const DATABASE_ID = "3e9d7eb9-e9fe-80d1-b198-e84dcbccf80e"

function createAction(): SelectionToolbarCustomAction {
  return {
    id: "context-action",
    name: "语境解析",
    icon: "book",
    providerId: "openai-default",
    systemPrompt: "",
    prompt: "",
    outputSchema: [{ id: "expression", name: "表达", type: "string", description: "" }],
  }
}

afterEach(() => {
  cleanup()
  fakeBrowser.reset()
})

beforeEach(() => {
  vi.clearAllMocks()
})

it("shares Notion connection state so the default radio enables right after connecting", async () => {
  const action = createAction()
  const config = structuredClone(DEFAULT_CONFIG)
  config.selectionToolbar.customActions = [action]
  await fakeBrowser.storage.local.set({ [CONFIG_STORAGE_KEY]: config })
  await storage.setItem<NotionNotesSettings>(NOTION_SETTINGS_KEY, {
    token: "ntn_example",
    databaseId: DATABASE_ID,
    databaseName: "Read-Frog-Notes",
    existingActionId: action.id,
    existingSourceId: "source-1",
    sources: {},
  })

  let notionConnected = false
  sendMessage.mockImplementation(async (name: string) => {
    if (name === "getNotionConnectionState") {
      return {
        connected: notionConnected,
        databaseName: notionConnected ? "Read-Frog-Notes" : null,
      }
    }
    if (name === "configureNotionNotes") {
      notionConnected = true
      return { ok: true, databaseId: DATABASE_ID, databaseName: "Read-Frog-Notes" }
    }
    return undefined
  })

  const store = createStore()
  store.set(configAtom, config)
  store.set(saveToCardsOpenAtom, { notion: true })

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Provider store={store}>
        <CustomActionEditor.Provider action={action}>
          <ActionEditor.Form>
            <SaveToTab notebase={null} />
          </ActionEditor.Form>
        </CustomActionEditor.Provider>
      </Provider>
    </QueryClientProvider>,
  )

  const notionRadio = screen.getByRole("radio", {
    name: i18n.t("connectedApps.names.notion"),
  })
  await screen.findByLabelText("Notion PAT")
  await waitFor(() => expect(notionRadio).toBeDisabled())
  expect(notionRadio).toHaveAttribute("aria-checked", "false")

  // Several cards and the radio group share one initial background read.
  expect(
    sendMessage.mock.calls.filter(([name]) => name === "getNotionConnectionState"),
  ).toHaveLength(1)

  fireEvent.click(screen.getByRole("button", { name: "保存连接" }))

  await screen.findByText("连接成功")
  await waitFor(() => expect(notionRadio).toBeEnabled())

  fireEvent.click(notionRadio)
  await waitFor(() => expect(notionRadio).toHaveAttribute("aria-checked", "true"))
  expect(
    sendMessage.mock.calls.filter(([name]) => name === "getNotionConnectionState").length,
  ).toBeGreaterThanOrEqual(2)
})
