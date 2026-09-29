import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"

export const NOTION_SETTINGS_KEY = "local:notionNotesSettings" as const
export const NOTION_DATABASE_URL = "https://app.notion.com/p/3e9d7eb9e9fe80d1b198e84dcbccf80e"

export type NotionAction = Pick<SelectionToolbarCustomAction, "id" | "name" | "outputSchema">

export interface NotionSourceBinding {
  id: string
  viewId?: string
  /** Stable Action field ID -> stable Notion property ID. */
  fields: Record<string, string>
}

export interface NotionNotesSettings {
  token: string
  databaseId: string
  databaseName?: string
  existingActionId: string
  existingSourceId: string
  sources: Record<string, NotionSourceBinding>
}

export function parseNotionDatabaseId(value: string): string | null {
  const match = value.match(
    /([a-f\d]{8}-?[a-f\d]{4}-?[a-f\d]{4}-?[a-f\d]{4}-?[a-f\d]{12})(?:\b|$)/i,
  )
  if (!match) return null
  const raw = match[1]!.replaceAll("-", "").toLowerCase()
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}-${raw.slice(16, 20)}-${raw.slice(20)}`
}
