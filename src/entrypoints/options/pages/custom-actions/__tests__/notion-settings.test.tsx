// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { expect, it, vi } from "vitest"
import { storage } from "#imports"
import { configSchema } from "@/types/config/config"
import { configAtom, configFieldsAtomMap } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import {
  NOTION_DATABASE_URL,
  NOTION_SETTINGS_KEY,
  type NotionNotesSettings,
} from "@/utils/notion/connection"
import { NotionSettings } from "../notion-settings"

const sendMessage = vi.hoisted(() => vi.fn<(name: string, data?: unknown) => Promise<unknown>>())
vi.mock("@/utils/message", () => ({ sendMessage }))

it("prefills the saved PAT and verifies the connection when submitted", async () => {
  const config = structuredClone(DEFAULT_CONFIG)
  const action = {
    id: "context-action",
    name: "语境解析",
    icon: "book",
    providerId: "openai-default",
    systemPrompt: "",
    prompt: "",
    outputSchema: [
      { id: "expression", name: "表达", type: "string" as const, description: "", speaking: false },
    ],
  }
  config.selectionToolbar.customActions = [action]
  const store = createStore()
  expect(configSchema.safeParse(config).success).toBe(true)
  await storage.setItem("local:config", config)
  await storage.setItem<NotionNotesSettings>(NOTION_SETTINGS_KEY, {
    token: "ntn_example",
    databaseId: "3e9d7eb9-e9fe-80d1-b198-e84dcbccf80e",
    databaseName: "Read-Frog-Notes",
    existingActionId: action.id,
    existingSourceId: "source-1",
    sources: {},
  })
  store.set(configAtom, config)
  expect(store.get(configFieldsAtomMap.selectionToolbar).customActions).toHaveLength(1)
  sendMessage.mockImplementation((name: string) => {
    if (name === "configureNotionNotes") {
      return Promise.resolve({
        ok: true,
        databaseId: "3e9d7eb9-e9fe-80d1-b198-e84dcbccf80e",
        databaseName: "Read-Frog-Notes",
      })
    }
    throw new Error(`Unexpected message: ${name}`)
  })

  render(
    <Provider store={store}>
      <NotionSettings />
    </Provider>,
  )

  const pat = await screen.findByLabelText("Notion PAT")
  expect(pat).toHaveValue("ntn_example")
  expect(pat).toHaveAttribute("type", "password")
  fireEvent.click(screen.getByRole("button", { name: "显示 PAT" }))
  expect(pat).toHaveAttribute("type", "text")
  const databaseInput = screen.getByLabelText("数据库链接")
  fireEvent.change(databaseInput, {
    target: { value: "https://app.notion.com/p/11111111111111111111111111111111" },
  })
  expect(screen.queryByRole("link", { name: /Read-Frog-Notes/ })).not.toBeInTheDocument()
  fireEvent.change(databaseInput, { target: { value: NOTION_DATABASE_URL } })
  fireEvent.submit(screen.getByRole("button", { name: "保存连接" }).closest("form")!)

  await waitFor(() => expect(screen.getByText("连接成功")).toBeInTheDocument())
  expect(sendMessage).toHaveBeenCalledWith("configureNotionNotes", {
    token: "ntn_example",
    databaseUrl: NOTION_DATABASE_URL,
    existingActionId: action.id,
  })
  expect(sendMessage.mock.calls.filter(([name]) => name === "configureNotionNotes")).toHaveLength(1)
  expect(screen.getByRole("link", { name: /Read-Frog-Notes/ })).toHaveAttribute(
    "href",
    NOTION_DATABASE_URL,
  )
})
