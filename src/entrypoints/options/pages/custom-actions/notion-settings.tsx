import type { NotionNotesSettings } from "@/utils/notion/connection"
import { IconExternalLink, IconEye, IconEyeOff } from "@tabler/icons-react"
import { useAtomValue } from "jotai"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { storage } from "#imports"
import { Button } from "@/components/ui/base-ui/button"
import { Field, FieldError, FieldLabel, FieldTitle } from "@/components/ui/base-ui/field"
import { Input } from "@/components/ui/base-ui/input"
import { configFieldsAtomMap } from "@/utils/atoms/config"
import { sendMessage } from "@/utils/message"
import {
  NOTION_DATABASE_URL,
  NOTION_SETTINGS_KEY,
  parseNotionDatabaseId,
} from "@/utils/notion/connection"

type Feedback = { type: "success" | "error"; message: string }

export function NotionSettings({ onConnected }: { onConnected?: () => void }) {
  const actions = useAtomValue(configFieldsAtomMap.selectionToolbar).customActions
  const [token, setToken] = useState("")
  const [showToken, setShowToken] = useState(false)
  const [databaseUrl, setDatabaseUrl] = useState(NOTION_DATABASE_URL)
  const [linkedDatabase, setLinkedDatabase] = useState<{ id: string; name: string } | null>(null)
  const [existingActionId, setExistingActionId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [tokenError, setTokenError] = useState("")
  const [databaseError, setDatabaseError] = useState("")
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    let active = true
    void storage
      .getItem<NotionNotesSettings>(NOTION_SETTINGS_KEY)
      .then((settings) => {
        if (!active || !settings) return
        setToken(settings.token)
        setDatabaseUrl(`https://app.notion.com/p/${settings.databaseId.replaceAll("-", "")}`)
        setLinkedDatabase({
          id: settings.databaseId,
          name:
            settings.databaseName ??
            (settings.databaseId === parseNotionDatabaseId(NOTION_DATABASE_URL)
              ? "Read-Frog-Notes"
              : "Notion 数据库"),
        })
        setExistingActionId(settings.existingActionId)
      })
      .catch(() => {
        if (active) setLoadError(true)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      clearTimeout(feedbackTimer.current)
    }
  }, [])

  function showFeedback(type: Feedback["type"], message: string) {
    clearTimeout(feedbackTimer.current)
    setFeedback({ type, message })
    feedbackTimer.current = setTimeout(() => setFeedback(null), 3000)
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || loading || loadError) return
    const databaseId = parseNotionDatabaseId(databaseUrl)
    const actionId =
      actions.find((item) => item.id === existingActionId)?.id ??
      actions.find((item) => item.name === "语境解析")?.id
    setTokenError(token.trim() ? "" : "请输入 Notion PAT。")
    setDatabaseError(databaseId ? "" : "请输入有效的 Notion 数据库链接。")
    if (!token.trim() || !databaseId) return
    if (!actionId || !actions.some((item) => item.id === actionId)) {
      showFeedback("error", "找不到与 collection-1 对应的「语境解析」指令。")
      return
    }

    setSaving(true)
    setFeedback(null)
    try {
      const outcome = await sendMessage("configureNotionNotes", {
        token: token.trim(),
        databaseUrl: databaseUrl.trim(),
        existingActionId: actionId,
      })
      if (outcome.ok) {
        setDatabaseUrl(`https://app.notion.com/p/${outcome.databaseId.replaceAll("-", "")}`)
        setLinkedDatabase({ id: outcome.databaseId, name: outcome.databaseName })
        setExistingActionId(actionId)
        onConnected?.()
        showFeedback("success", "连接成功")
      } else {
        showFeedback("error", outcome.message)
      }
    } catch {
      showFeedback("error", "连接失败，请重试。")
    } finally {
      setSaving(false)
    }
  }

  const databaseId = parseNotionDatabaseId(databaseUrl)

  return (
    <div className="flex flex-col gap-4">
      <FieldTitle>Notion Connect</FieldTitle>
      {loading ? (
        <p className="text-sm text-muted-foreground" role="status">
          正在读取连接设置…
        </p>
      ) : loadError ? (
        <p className="text-sm text-destructive" role="alert">
          无法读取本机 Notion 设置，请刷新页面重试。
        </p>
      ) : (
        <form className="flex flex-col gap-4" noValidate onSubmit={handleSave}>
          <Field className="gap-1.5" data-invalid={!!tokenError}>
            <FieldLabel htmlFor="notion-token">Notion PAT</FieldLabel>
            <div className="relative">
              <Input
                id="notion-token"
                className="pr-10"
                type={showToken ? "text" : "password"}
                autoComplete="off"
                spellCheck={false}
                value={token}
                aria-invalid={!!tokenError}
                aria-describedby={tokenError ? "notion-token-error" : undefined}
                onChange={(event) => {
                  setToken(event.target.value)
                  setTokenError("")
                  setFeedback(null)
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute top-0 right-0 text-muted-foreground hover:text-foreground active:!translate-y-0"
                aria-label={showToken ? "隐藏 PAT" : "显示 PAT"}
                onClick={() => setShowToken(!showToken)}
              >
                {showToken ? <IconEyeOff className="size-4" /> : <IconEye className="size-4" />}
              </Button>
            </div>
            {tokenError && <FieldError id="notion-token-error">{tokenError}</FieldError>}
          </Field>
          <Field className="gap-1.5" data-invalid={!!databaseError}>
            <FieldLabel htmlFor="notion-database">数据库链接</FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="notion-database"
                className="min-w-48 flex-1"
                type="url"
                autoComplete="off"
                spellCheck={false}
                value={databaseUrl}
                aria-invalid={!!databaseError}
                aria-describedby={databaseError ? "notion-database-error" : undefined}
                onChange={(event) => {
                  setDatabaseUrl(event.target.value)
                  setDatabaseError("")
                  setFeedback(null)
                }}
              />
              {databaseId && linkedDatabase?.id === databaseId && (
                <Button
                  variant="outline"
                  nativeButton={false}
                  render={
                    <a
                      href={`https://app.notion.com/p/${databaseId.replaceAll("-", "")}`}
                      role="link"
                      target="_blank"
                      rel="noreferrer"
                    />
                  }
                >
                  {linkedDatabase.name} <IconExternalLink className="size-4" aria-hidden="true" />
                </Button>
              )}
            </div>
            {databaseError && <FieldError id="notion-database-error">{databaseError}</FieldError>}
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={saving}>
              {saving ? "正在连接…" : "保存连接"}
            </Button>
            {feedback && (
              <span
                className={
                  feedback.type === "success"
                    ? "text-sm text-emerald-700 dark:text-emerald-400"
                    : "text-sm text-destructive"
                }
                role={feedback.type === "error" ? "alert" : "status"}
              >
                {feedback.message}
              </span>
            )}
          </div>
        </form>
      )}
    </div>
  )
}
