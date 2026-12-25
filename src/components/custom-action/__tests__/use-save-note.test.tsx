// @vitest-environment jsdom
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import { act, renderHook } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useSaveNote } from "../use-save-note"

const mocks = vi.hoisted(() => ({
  notebaseSave: vi.fn<(...args: any[]) => any>(),
  sendMessage: vi.fn<(...args: any[]) => any>(),
  toastAdd: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("../use-save-to-notebase", () => ({
  useSaveToNotebase: () => ({
    save: mocks.notebaseSave,
    isSaving: false,
    isAuthenticated: true,
    hasCurrentAccount: true,
  }),
}))

vi.mock("@/utils/message", () => ({
  sendMessage: (...args: any[]) => mocks.sendMessage(...args),
}))

vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: { add: mocks.toastAdd, close: vi.fn<(...args: any[]) => any>() },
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

const notes = [{ term: "ephemeral" }]

function renderSaveNote() {
  const store = createStore()
  return renderHook(() => useSaveNote(), {
    wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
  })
}

describe("useSaveNote destination contract", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.notebaseSave.mockResolvedValue("saved")
    mocks.toastAdd.mockReturnValue("toast-id")
  })

  it("saves to the action's Notion default when destination is omitted", async () => {
    mocks.sendMessage.mockImplementation(async (type: string) =>
      type === "saveNotionNote" ? { ok: true, url: "https://www.notion.so/page-1" } : undefined,
    )
    const { result } = renderSaveNote()
    const notionAction = { ...action, saveDestination: "notion" as const }

    let outcome: string | undefined
    await act(async () => {
      outcome = await result.current.save({ action: notionAction, results: notes })
    })

    expect(outcome).toBe("saved")
    expect(mocks.sendMessage).toHaveBeenCalledWith("saveNotionNote", {
      action: expect.objectContaining({ id: "action-1" }),
      result: { term: "ephemeral" },
    })
    expect(mocks.notebaseSave).not.toHaveBeenCalled()
  })

  it("never silently falls back to Notebase when the Notion default is not connected", async () => {
    mocks.sendMessage.mockImplementation(async (type: string) =>
      type === "saveNotionNote"
        ? { ok: false, code: "setup_required", message: "Connect Notion first" }
        : undefined,
    )
    const { result } = renderSaveNote()
    const notionAction = { ...action, saveDestination: "notion" as const }

    let outcome: string | undefined
    await act(async () => {
      outcome = await result.current.save({ action: notionAction, results: notes })
    })

    expect(outcome).toBe("failed")
    expect(mocks.notebaseSave).not.toHaveBeenCalled()
    expect(mocks.toastAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "error",
        title: "connectedApps.toast.notion.setupRequired",
      }),
    )
  })

  it("keeps notebase fallback for non-Notion defaults and explicit overrides", async () => {
    mocks.sendMessage.mockImplementation(async (type: string) =>
      type === "saveNotionNote" ? { ok: true, url: "https://www.notion.so/page-1" } : undefined,
    )
    const { result } = renderSaveNote()

    await act(async () => {
      await result.current.save({ action, results: notes })
    })
    expect(mocks.notebaseSave).toHaveBeenCalledWith({ action, results: notes })

    mocks.notebaseSave.mockClear()
    await act(async () => {
      await result.current.save({ action, results: notes, destination: "notion" })
    })
    expect(mocks.notebaseSave).not.toHaveBeenCalled()
    expect(mocks.sendMessage).toHaveBeenCalledWith("saveNotionNote", expect.anything())
  })
})
