import type { SaveToNotebaseOutcome, SaveToNotebaseRequest } from "./use-save-to-notebase"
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

function showFailureToast(actionId: string, outcome: { code?: string; message: string }) {
  const setupRequired = outcome.code === "setup_required"
  const toastId = toastManager.add({
    type: "error",
    title: i18n.t(
      setupRequired
        ? "connectedApps.toast.notion.setupRequired"
        : "connectedApps.toast.notion.failed",
    ),
    description: outcome.message,
    ...(setupRequired && {
      actionProps: {
        children: i18n.t("connectedApps.toast.notion.goConnect"),
        onClick: () => {
          toastManager.close(toastId)
          void sendMessage("openOptionsPage", {
            route: buildCustomActionOptionsRoute(actionId, { tab: "save", card: "notion" }),
          })
        },
      },
    }),
  })
}

/**
 * Saves an action's result to Notion, one page per note: the background makes
 * the Notion calls. A failed note says why and offers the Notion settings; the
 * notes before it stay saved.
 */
export function useSaveToNotion() {
  const [isSaving, setIsSaving] = useState(false)

  const save = async (request: SaveToNotebaseRequest): Promise<SaveToNotebaseOutcome> => {
    const { action, results } = request
    if (results.length === 0) return "failed"

    setIsSaving(true)
    let saved = 0
    let lastUrl: string | null = null
    try {
      for (const result of results) {
        const outcome = await saveOneNote(action, result)
        if (!outcome.ok) {
          showFailureToast(action.id, outcome)
          return saved > 0 ? "saved" : "failed"
        }
        saved++
        lastUrl = outcome.url
      }
      showSavedToast(saved, lastUrl)
      return "saved"
    } finally {
      setIsSaving(false)
    }
  }

  return { save, isSaving }
}
