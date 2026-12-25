import type { SaveToNotebaseOutcome, SaveToNotebaseRequest } from "./use-save-to-notebase"
import type { SaveDestination } from "@/types/config/connected-apps"
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import type { NotionAction } from "@/utils/notion/connection"
import { useState } from "react"
import { toastManager } from "@/components/ui/base-ui/toast"
import { i18n } from "@/utils/i18n"
import { sendMessage } from "@/utils/message"
import { buildCustomActionOptionsRoute } from "@/utils/navigation"

type NotionSaveResult =
  | { ok: true; url: string }
  | { ok: false; code?: "setup_required"; message: string }

export type NotionSaveRequest = SaveToNotebaseRequest & {
  onRetried?: (outcome: SaveToNotebaseOutcome, destination: SaveDestination) => void
}

function toNotionAction(action: SelectionToolbarCustomAction): NotionAction {
  return { id: action.id, name: action.name, outputSchema: action.outputSchema }
}

async function saveOneNote(
  action: SelectionToolbarCustomAction,
  result: Record<string, unknown>,
): Promise<NotionSaveResult> {
  try {
    return await sendMessage("saveNotionNote", { action: toNotionAction(action), result })
  } catch {
    return { ok: false, message: i18n.t("connectedApps.toast.notion.noResponse") }
  }
}

function openNotionSettings(actionId: string) {
  void sendMessage("openOptionsPage", {
    route: buildCustomActionOptionsRoute(actionId, { tab: "save", card: "notion" }),
  })
}

function showSavedToast(saved: number, url: string | null) {
  const toastId = toastManager.add({
    type: "success",
    title:
      saved > 1
        ? i18n.t("connectedApps.toast.notion.savedMany", [String(saved)])
        : i18n.t("connectedApps.toast.notion.saved"),
    ...(url && {
      actionProps: {
        children: i18n.t("connectedApps.toast.notion.openNote"),
        onClick: () => {
          toastManager.close(toastId)
          void sendMessage("openPage", { url })
        },
      },
    }),
  })
}

interface FailureToastOptions {
  actionId: string
  outcome: { code?: string; message: string }
  savedCount: number
  unsavedCount: number
  onRetry: () => void
}

function showFailureToast({
  actionId,
  outcome,
  savedCount,
  unsavedCount,
  onRetry,
}: FailureToastOptions) {
  const setupRequired = outcome.code === "setup_required"
  const totalCount = savedCount + unsavedCount
  const title =
    totalCount === 1
      ? i18n.t(
          setupRequired
            ? "connectedApps.toast.notion.setupRequired"
            : "connectedApps.toast.notion.failed",
        )
      : i18n.t("connectedApps.toast.notion.partlySaved", [String(savedCount), String(unsavedCount)])
  const retryButton = {
    label:
      totalCount === 1
        ? i18n.t("connectedApps.toast.retry")
        : i18n.t("connectedApps.toast.notion.retryUnsaved", [String(unsavedCount)]),
    onClick: onRetry,
  }
  const connectButton = {
    label: i18n.t("connectedApps.toast.notion.goConnect"),
    onClick: () => openNotionSettings(actionId),
  }
  const buttons = setupRequired
    ? savedCount > 0
      ? [retryButton, connectButton]
      : [connectButton, retryButton]
    : [retryButton]

  let toastId = ""
  const press = (onClick: () => void) => () => {
    toastManager.close(toastId)
    onClick()
  }
  toastId = toastManager.add({
    type: totalCount > 1 && savedCount > 0 ? "warning" : "error",
    title,
    description: outcome.message,
    actionProps: { children: buttons[0]!.label, onClick: press(buttons[0]!.onClick) },
    ...(buttons.length > 1 && {
      data: {
        secondaryActions: buttons.slice(1).map((button) => ({
          children: button.label,
          onClick: press(button.onClick),
        })),
      },
    }),
  })
}

/**
 * Saves an action's result to Notion, one page per note: the background makes
 * the Notion calls. Stops at the first failure and reports "failed" unless every
 * note went in, so the caller's card or editor stays editable; the toast states
 * how many were saved and not saved, and its Retry only sends the unsaved ones.
 */
export function useSaveToNotion() {
  const [isSaving, setIsSaving] = useState(false)

  const runSave = async (
    request: NotionSaveRequest,
    alreadySaved = 0,
  ): Promise<SaveToNotebaseOutcome> => {
    const { action, results } = request
    if (results.length === 0) return "failed"

    setIsSaving(true)
    let saved = 0
    let lastUrl: string | null = null
    try {
      for (const result of results) {
        const outcome = await saveOneNote(action, result)
        if (!outcome.ok) {
          const unsavedResults = results.slice(saved)
          const savedCount = alreadySaved + saved
          showFailureToast({
            actionId: action.id,
            outcome,
            savedCount,
            unsavedCount: unsavedResults.length,
            onRetry: () => {
              void runSave({ ...request, results: unsavedResults }, savedCount).then(
                (retryOutcome) => {
                  request.onRetried?.(retryOutcome, "notion")
                },
              )
            },
          })
          return "failed"
        }
        saved++
        lastUrl = outcome.url
      }
      showSavedToast(alreadySaved + saved, lastUrl)
      return "saved"
    } finally {
      setIsSaving(false)
    }
  }

  const save = (request: NotionSaveRequest): Promise<SaveToNotebaseOutcome> => runSave(request)

  return { save, isSaving }
}
