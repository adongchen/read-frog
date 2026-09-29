import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import { useState } from "react"
import { Button } from "@/components/ui/base-ui/button"
import { toastManager } from "@/components/ui/base-ui/toast"
import { sendMessage } from "@/utils/message"

export function SaveToNotionButton({
  action,
  isRunning,
  result,
}: {
  action: SelectionToolbarCustomAction
  isRunning: boolean
  result: Record<string, unknown> | null
}) {
  const [isSaving, setIsSaving] = useState(false)

  async function handleClick() {
    if (!result || isSaving) return
    setIsSaving(true)
    try {
      const outcome = await sendMessage("saveNotionNote", {
        action: { id: action.id, name: action.name, outputSchema: action.outputSchema },
        result,
      })
      if (outcome.ok) {
        const toastId = toastManager.add({
          type: "success",
          title: "已保存到 Notion",
          actionProps: {
            children: "打开笔记",
            onClick: () => {
              toastManager.close(toastId)
              void sendMessage("openPage", { url: outcome.url })
            },
          },
        })
      } else {
        toastManager.add({
          type: "error",
          title: "保存到 Notion 失败",
          description: outcome.message,
        })
        if (outcome.code === "setup_required") {
          void sendMessage("openOptionsPage", {
            route: `/custom-actions?actionId=${encodeURIComponent(action.id)}`,
          })
        }
      }
    } catch {
      toastManager.add({
        type: "error",
        title: "保存到 Notion 失败",
        description: "扩展后台没有响应。",
      })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Button
      type="button"
      variant="brand"
      size="sm"
      disabled={isRunning || !result || isSaving}
      onClick={handleClick}
    >
      {isSaving ? "保存中…" : "保存到 Notion"}
    </Button>
  )
}
