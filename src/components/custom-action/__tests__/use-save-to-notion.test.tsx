import type { SaveToNotebaseOutcome } from "../use-save-to-notebase"
// @vitest-environment jsdom
import type { SaveDestination } from "@/types/config/connected-apps"
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { i18n } from "@/utils/i18n"
import { useSaveToNotion } from "../use-save-to-notion"

const mocks = vi.hoisted(() => ({
  sendMessage: vi.fn<(...args: any[]) => any>(),
  toastAdd: vi.fn<(...args: any[]) => any>(),
  toastClose: vi.fn<(...args: any[]) => any>(),
}))

vi.mock("@/utils/message", () => ({ sendMessage: (...args: any[]) => mocks.sendMessage(...args) }))
vi.mock("@/components/ui/base-ui/toast", () => ({
  toastManager: { add: mocks.toastAdd, close: mocks.toastClose },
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

const DEFAULT_RESULTS = [{ term: "ephemeral" }]

function Probe({
  results = DEFAULT_RESULTS,
  onOutcome,
  onRetried,
}: {
  results?: Array<Record<string, unknown>>
  onOutcome?: (outcome: SaveToNotebaseOutcome) => void
  onRetried?: (outcome: SaveToNotebaseOutcome, destination: SaveDestination) => void
}) {
  const { save, isSaving } = useSaveToNotion()
  return (
    <button
      type="button"
      disabled={isSaving}
      onClick={() =>
        void save({ action, results, onRetried }).then((outcome) => onOutcome?.(outcome))
      }
    >
      save
    </button>
  )
}

function clickSave() {
  fireEvent.click(screen.getByRole("button", { name: "save" }))
}

describe("useSaveToNotion", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.toastAdd.mockReset().mockReturnValue("toast-id")
    mocks.toastClose.mockReset()
  })

  it("saves every note and offers the last one", async () => {
    let page = 0
    mocks.sendMessage.mockImplementation(async (type: string) => {
      if (type !== "saveNotionNote") return undefined
      page++
      return { ok: true, url: `https://www.notion.so/page-${page}` }
    })

    render(<Probe results={[{ term: "one" }, { term: "two" }]} />)
    clickSave()

    await waitFor(() => expect(mocks.sendMessage).toHaveBeenCalledTimes(2))
    expect(mocks.sendMessage).toHaveBeenCalledWith("saveNotionNote", {
      action: { id: "action-1", name: "Summarize", outputSchema: action.outputSchema },
      result: { term: "one" },
    })
    expect(mocks.toastAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "success",
        title: "connectedApps.toast.notion.savedMany",
      }),
    )

    const toast = mocks.toastAdd.mock.calls[0]![0] as {
      actionProps: { children: string; onClick: () => void }
    }
    expect(toast.actionProps.children).toBe("connectedApps.toast.notion.openNote")
    toast.actionProps.onClick()
    expect(mocks.sendMessage).toHaveBeenCalledWith("openPage", {
      url: "https://www.notion.so/page-2",
    })
  })

  it("offers the Notion card when the save finds it not connected", async () => {
    mocks.sendMessage.mockResolvedValue({
      ok: false,
      code: "setup_required",
      message: "请先在 Custom AI Actions 设置中连接 Notion。",
    })

    render(<Probe />)
    clickSave()

    await waitFor(() =>
      expect(mocks.toastAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "error",
          title: "connectedApps.toast.notion.setupRequired",
          description: "请先在 Custom AI Actions 设置中连接 Notion。",
        }),
      ),
    )
    const toast = mocks.toastAdd.mock.calls[0]![0] as {
      actionProps: { children: string; onClick: () => void }
    }
    expect(toast.actionProps.children).toBe("connectedApps.toast.notion.goConnect")
    toast.actionProps.onClick()
    expect(mocks.sendMessage).toHaveBeenCalledWith("openOptionsPage", {
      route: "/custom-actions?actionId=action-1&tab=save&card=notion",
    })
  })

  it("says the background did not answer, and saves nothing twice", async () => {
    mocks.sendMessage.mockRejectedValue(new Error("no listener"))

    render(<Probe />)
    clickSave()

    await waitFor(() =>
      expect(mocks.toastAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "error",
          title: "connectedApps.toast.notion.failed",
          description: "connectedApps.toast.notion.noResponse",
        }),
      ),
    )
    expect(mocks.sendMessage).toHaveBeenCalledTimes(1)
  })

  it("does nothing without a note", async () => {
    render(<Probe results={[]} />)
    clickSave()

    await waitFor(() => expect(screen.getByRole("button", { name: "save" })).toBeEnabled())
    expect(mocks.sendMessage).not.toHaveBeenCalled()
    expect(mocks.toastAdd).not.toHaveBeenCalled()
  })

  it("returns failed on a partial batch, reports counts, and retries only unsaved notes", async () => {
    let attempt = 0
    mocks.sendMessage.mockImplementation(async (type: string) => {
      if (type !== "saveNotionNote") return undefined
      attempt++
      if (attempt === 2) return { ok: false, message: "Notion rate limited" }
      return { ok: true, url: `https://www.notion.so/page-${attempt}` }
    })
    const onOutcome = vi.fn<(outcome: SaveToNotebaseOutcome) => void>()
    const onRetried =
      vi.fn<(outcome: SaveToNotebaseOutcome, destination: SaveDestination) => void>()
    const translate = vi.spyOn(i18n, "t")

    try {
      render(
        <Probe
          results={[{ term: "one" }, { term: "two" }, { term: "three" }]}
          onOutcome={onOutcome}
          onRetried={onRetried}
        />,
      )
      clickSave()

      await waitFor(() => expect(onOutcome).toHaveBeenCalledWith("failed"))
      expect(translate).toHaveBeenCalledWith("connectedApps.toast.notion.partlySaved", ["1", "2"])
      const saveCalls = () =>
        mocks.sendMessage.mock.calls
          .filter(([type]) => type === "saveNotionNote")
          .map(([, payload]) => (payload as { result: { term: string } }).result.term)
      expect(saveCalls()).toEqual(["one", "two"])
      expect(screen.getByRole("button", { name: "save" })).toBeEnabled()

      const toast = mocks.toastAdd.mock.calls.at(-1)?.[0] as {
        type: string
        actionProps: { children: string; onClick: () => void }
      }
      expect(toast.type).toBe("warning")
      expect(toast.actionProps.children).toBe("connectedApps.toast.notion.retryUnsaved")

      toast.actionProps.onClick()

      await waitFor(() => expect(onRetried).toHaveBeenCalledWith("saved", "notion"))
      // Already-saved "one" is never sent twice; unattempted "three" is not lost.
      expect(saveCalls()).toEqual(["one", "two", "two", "three"])
    } finally {
      translate.mockRestore()
    }
  })

  it("reports cumulative counts and failed again when a retry also fails", async () => {
    let attempt = 0
    mocks.sendMessage.mockImplementation(async (type: string) => {
      if (type !== "saveNotionNote") return undefined
      attempt++
      return attempt === 2 || attempt === 3
        ? { ok: false, message: "still failing" }
        : { ok: true, url: `https://www.notion.so/page-${attempt}` }
    })
    const onOutcome = vi.fn<(outcome: SaveToNotebaseOutcome) => void>()
    const onRetried =
      vi.fn<(outcome: SaveToNotebaseOutcome, destination: SaveDestination) => void>()
    const translate = vi.spyOn(i18n, "t")

    try {
      render(
        <Probe
          results={[{ term: "one" }, { term: "two" }]}
          onOutcome={onOutcome}
          onRetried={onRetried}
        />,
      )
      clickSave()

      await waitFor(() => expect(onOutcome).toHaveBeenCalledWith("failed"))
      const toast = mocks.toastAdd.mock.calls.at(-1)?.[0] as {
        actionProps: { onClick: () => void }
      }
      toast.actionProps.onClick()

      await waitFor(() => expect(onRetried).toHaveBeenCalledWith("failed", "notion"))
      const countCalls = translate.mock.calls.filter(
        ([key]) => key === "connectedApps.toast.notion.partlySaved",
      )
      expect(countCalls).toHaveLength(2)
      expect(countCalls.at(-1)).toEqual(["connectedApps.toast.notion.partlySaved", ["1", "1"]])
      expect(screen.getByRole("button", { name: "save" })).toBeEnabled()
    } finally {
      translate.mockRestore()
    }
  })
})
