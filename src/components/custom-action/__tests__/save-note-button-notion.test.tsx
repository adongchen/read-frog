// @vitest-environment jsdom
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { SaveNoteButton } from "../save-note-button"

const toastManagerMock = vi.hoisted(() => ({
  add: vi.fn<(...args: any[]) => any>(),
  close: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: toastManagerMock,
}))

vi.mock("@/utils/message", () => ({
  sendMessage: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/auth/auth-client", () => ({
  authClient: { useSession: () => ({ data: null, isPending: false }) },
}))

// Anki and Maimemo are not under test here: their connection would ask the
// account. Notion's connection is the message this file's tests control.
vi.mock("@/hooks/use-maimemo-connected", () => ({
  useConnectedAppStates: () => ({ anki: false, maimemo: false }),
}))

const action: SelectionToolbarCustomAction = {
  id: "action-1",
  name: "Summarize",
  icon: "tabler:sparkles",
  providerId: "provider-1",
  systemPrompt: "system",
  prompt: "prompt",
  outputSchema: [{ id: "field-term", name: "term", type: "string", description: "" }],
}

function renderButton(panelAction: SelectionToolbarCustomAction = action) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <Provider store={createStore()}>
        <SaveNoteButton
          action={panelAction}
          failed={false}
          isRunning={false}
          result={{ term: "ephemeral" }}
          surface="selection_toolbar"
        />
      </Provider>
    </QueryClientProvider>,
  )
}

async function openMenu() {
  const trigger = screen.getByRole("button", { name: i18n.t("connectedApps.menu.label") })
  fireEvent.pointerDown(trigger)
  fireEvent.click(trigger)
  return await screen.findByRole("menu")
}

describe("saving to Notion from the native save button", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    toastManagerMock.add.mockReset().mockReturnValue("toast-id")
    toastManagerMock.close.mockReset()
    vi.mocked(sendMessage).mockImplementation((async (type: string) => {
      if (type === "getNotionConnectionState") {
        return { connected: true, databaseName: "Read-Frog-Notes" }
      }
      if (type === "saveNotionNote") return { ok: true, url: "https://www.notion.so/page" }
      return undefined
    }) as unknown as typeof sendMessage)
  })

  it("lists Notion beside the other destinations and saves this result there", async () => {
    renderButton()
    await openMenu()

    fireEvent.click(screen.getByRole("menuitem", { name: /connectedApps\.names\.notion/ }))

    await waitFor(() =>
      expect(sendMessage).toHaveBeenCalledWith("saveNotionNote", {
        action: { id: "action-1", name: "Summarize", outputSchema: action.outputSchema },
        result: { term: "ephemeral" },
      }),
    )
    expect(toastManagerMock.add).toHaveBeenCalledWith(
      expect.objectContaining({ type: "success", title: "connectedApps.toast.notion.saved" }),
    )
    // The menu's choice is for this save only.
    expect(
      screen.getByRole("button", { name: i18n.t("action.saveToNotebase") }),
    ).toBeInTheDocument()
  })

  it("saves to Notion as the action's default destination", async () => {
    renderButton({ ...action, saveDestination: "notion" })

    const saveButton = await screen.findByRole("button", {
      name: i18n.t("connectedApps.saveTo.notion"),
    })
    fireEvent.click(saveButton)

    await waitFor(() =>
      expect(sendMessage).toHaveBeenCalledWith(
        "saveNotionNote",
        expect.objectContaining({ result: { term: "ephemeral" } }),
      ),
    )
  })

  it("sends the reader to the Notion card when it isn't connected", async () => {
    vi.mocked(sendMessage).mockImplementation((async (type: string) => {
      if (type === "getNotionConnectionState") {
        return { connected: false, databaseName: null }
      }
      return undefined
    }) as unknown as typeof sendMessage)
    renderButton()
    await openMenu()
    // Anki and Maimemo offer their own connect links too, so wait on this row's.
    await waitFor(() =>
      expect(
        screen.getByRole("menuitem", { name: /connectedApps\.names\.notion/ }),
      ).toHaveTextContent("connectedApps.menu.goConnect"),
    )

    fireEvent.click(screen.getByRole("menuitem", { name: /connectedApps\.names\.notion/ }))

    expect(sendMessage).toHaveBeenCalledWith("openOptionsPage", {
      route: "/custom-actions?actionId=action-1&tab=save&card=notion",
    })
    expect(sendMessage).not.toHaveBeenCalledWith("saveNotionNote", expect.anything())
  })
})
