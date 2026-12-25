import type {
  NotionAction,
  NotionNotesSettings,
  NotionSourceBinding,
} from "@/utils/notion/connection"
import { storage } from "#imports"
import { onMessage } from "@/utils/message"
import { NOTION_SETTINGS_KEY, parseNotionDatabaseId } from "@/utils/notion/connection"

const NOTION_VERSION = "2026-03-11"

interface NotionProperty {
  id: string
  name: string
  type: string
}

interface NotionSource {
  id: string
  properties: Record<string, NotionProperty>
}

interface NotionDatabase {
  data_sources: Array<{ id: string; name: string }>
  title?: Array<{ plain_text?: string; text?: { content: string } }>
}

interface NotionView {
  id: string
  name: string
  type: string
  data_source_id: string | null
}

class NotionNotesError extends Error {}

async function notionRequest<T>(
  token: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(`https://api.notion.com/v1/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Notion-Version": NOTION_VERSION,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (response.status === 429 && attempt === 0) {
      const seconds = Number(response.headers.get("Retry-After") ?? 1)
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(Math.max(seconds || 1, 1), 30) * 1000),
      )
      continue
    }
    if (!response.ok) {
      if (response.status === 401) throw new NotionNotesError("Notion PAT 无效或已过期。")
      if (response.status === 403)
        throw new NotionNotesError("Notion PAT 没有访问或修改此数据库的权限。")
      if (response.status === 404)
        throw new NotionNotesError("找不到 Notion 数据库或数据源，请检查数据库链接与 PAT 权限。")
      const error = (await response.json().catch(() => null)) as { message?: string } | null
      throw new NotionNotesError(error?.message ?? `Notion 请求失败（HTTP ${response.status}）。`)
    }
    return (await response.json()) as T
  }
  throw new NotionNotesError("Notion 请求过于频繁，请稍后重试。")
}

async function getSettings(): Promise<NotionNotesSettings | null> {
  return (await storage.getItem<NotionNotesSettings>(NOTION_SETTINGS_KEY)) ?? null
}

async function saveSettings(settings: NotionNotesSettings): Promise<void> {
  await storage.setItem(NOTION_SETTINGS_KEY, settings)
}

export async function configureNotionNotes(input: {
  token?: string
  databaseUrl: string
  existingActionId: string
}): Promise<
  { ok: true; databaseId: string; databaseName: string } | { ok: false; message: string }
> {
  try {
    const old = await getSettings()
    const token = input.token?.trim() || old?.token
    const databaseId = parseNotionDatabaseId(input.databaseUrl)
    if (!token) throw new NotionNotesError("请输入 Notion PAT。")
    if (!databaseId) throw new NotionNotesError("请输入有效的 Notion 数据库链接。")
    if (!input.existingActionId) throw new NotionNotesError("请选择「语境解析」Action。")

    const database = await notionRequest<NotionDatabase>(token, "GET", `databases/${databaseId}`)
    if (!Array.isArray(database.data_sources)) {
      throw new NotionNotesError("目标不是可用的 Notion 数据库。")
    }
    const databaseName =
      database.title
        ?.map((item) => item.plain_text ?? item.text?.content ?? "")
        .join("")
        .trim() || "未命名数据库"
    const sameDatabase = old?.databaseId === databaseId
    const sameConnection = sameDatabase && old.existingActionId === input.existingActionId
    const existingSourceId = sameDatabase
      ? old.existingSourceId
      : database.data_sources.length === 1
        ? database.data_sources[0]!.id
        : ""
    if (
      !existingSourceId ||
      !database.data_sources.some((source) => source.id === existingSourceId)
    ) {
      throw new NotionNotesError(
        "无法确定 collection-1 的数据源：请确认目标数据库只有一个原始数据源。",
      )
    }
    await notionRequest<NotionSource>(token, "GET", `data_sources/${existingSourceId}`)
    await saveSettings({
      token,
      databaseId,
      databaseName,
      existingActionId: input.existingActionId,
      existingSourceId,
      sources: sameConnection ? old.sources : {},
    })
    return { ok: true, databaseId, databaseName }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Notion 连接失败。" }
  }
}

function propertyType(field: NotionAction["outputSchema"][number]) {
  return field.type === "number" ? { number: { format: "number" } } : { rich_text: {} }
}

function getProperties(source: NotionSource): NotionProperty[] {
  return Object.values(source.properties)
}

function getTitleProperty(source: NotionSource): NotionProperty {
  const property = getProperties(source).find((item) => item.type === "title")
  if (!property) throw new NotionNotesError("Notion 数据源缺少必需的标题列。")
  return property
}

function initialProperties(action: NotionAction): Record<string, unknown> {
  const titleField = action.outputSchema.find((field) => field.type === "string")
  let titleName = titleField?.name ?? "Name"
  if (!titleField) {
    while (action.outputSchema.some((field) => field.name === titleName)) titleName += " (title)"
  }
  return Object.fromEntries([
    [titleName, { title: {} }],
    ...action.outputSchema
      .filter((field) => field.id !== titleField?.id)
      .map((field) => [field.name, propertyType(field)]),
  ])
}

async function ensureSource(
  settings: NotionNotesSettings,
  action: NotionAction,
): Promise<NotionSourceBinding> {
  const stored = settings.sources[action.id]
  let binding = stored
  if (!binding) {
    let id: string
    if (action.id === settings.existingActionId) {
      id = settings.existingSourceId
    } else {
      const created = await notionRequest<NotionSource>(settings.token, "POST", "data_sources", {
        parent: { type: "database_id", database_id: settings.databaseId },
        title: [{ text: { content: action.name } }],
        properties: initialProperties(action),
      })
      id = created.id
    }
    binding = { id, fields: {} }
    settings.sources[action.id] = binding
    // Persist before subsequent API calls, so a failed save reuses this source.
    await saveSettings(settings)
  }

  if (action.id !== settings.existingActionId && !binding.viewId) {
    const listed = await notionRequest<{ results: NotionView[] }>(
      settings.token,
      "GET",
      `views?database_id=${settings.databaseId}&data_source_id=${binding.id}`,
    )
    const view = listed.results.find(
      (item) => item.data_source_id === binding.id && item.type === "table",
    )
    if (view) {
      if (view.name !== action.name) {
        await notionRequest<NotionView>(settings.token, "PATCH", `views/${view.id}`, {
          name: action.name,
        })
      }
      binding.viewId = view.id
    } else {
      const created = await notionRequest<NotionView>(settings.token, "POST", "views", {
        database_id: settings.databaseId,
        data_source_id: binding.id,
        name: action.name,
        type: "table",
      })
      binding.viewId = created.id
    }
    await saveSettings(settings)
  }
  return binding
}

async function syncSourceSchema(
  settings: NotionNotesSettings,
  action: NotionAction,
  binding: NotionSourceBinding,
): Promise<NotionSource> {
  let source = await notionRequest<NotionSource>(
    settings.token,
    "GET",
    `data_sources/${binding.id}`,
  )
  const initialBinding =
    action.id === settings.existingActionId && Object.keys(binding.fields).length === 0
  const titleProperty = getTitleProperty(source)
  const titleField =
    initialBinding &&
    (action.outputSchema.find(
      (field) => field.type === "string" && field.name === titleProperty.name,
    ) ??
      (titleProperty.name === "Name"
        ? action.outputSchema.find((field) => field.type === "string")
        : undefined))
  if (titleField) binding.fields[titleField.id] = titleProperty.id

  const patch: Record<string, unknown> = {}
  const claimed = new Set(Object.values(binding.fields))
  for (const field of action.outputSchema) {
    const propertyId = binding.fields[field.id]
    const property = propertyId
      ? getProperties(source).find((item) => item.id === propertyId)
      : getProperties(source).find((item) => item.name === field.name && !claimed.has(item.id))
    if (propertyId && !property) {
      throw new NotionNotesError(
        `Notion 列「${field.name}」已被删除，请在 Notion 中恢复该列后重试。`,
      )
    }
    if (!property) {
      if (getProperties(source).some((item) => item.name === field.name)) {
        throw new NotionNotesError(`Notion 列名「${field.name}」与历史字段冲突。`)
      }
      patch[field.name] = propertyType(field)
      continue
    }
    if (
      property.type !== (field.type === "number" ? "number" : "rich_text") &&
      property.type !== "title"
    ) {
      throw new NotionNotesError(`Notion 列「${field.name}」的类型与 Action 输出不一致。`)
    }
    if (property.type === "title" && field.type !== "string") {
      throw new NotionNotesError(`Notion 标题列「${field.name}」只能保存文本。`)
    }
    binding.fields[field.id] = property.id
    claimed.add(property.id)
    if (property.name !== field.name) patch[property.id] = { name: field.name }
  }

  if (Object.keys(patch).length > 0) {
    await notionRequest<NotionSource>(settings.token, "PATCH", `data_sources/${binding.id}`, {
      properties: patch,
    })
    source = await notionRequest<NotionSource>(settings.token, "GET", `data_sources/${binding.id}`)
  }
  for (const field of action.outputSchema) {
    const property = getProperties(source).find(
      (item) => item.id === binding.fields[field.id] || item.name === field.name,
    )
    if (!property || property.name !== field.name) {
      throw new NotionNotesError(`无法同步 Notion 列「${field.name}」。`)
    }
    binding.fields[field.id] = property.id
  }
  await saveSettings(settings)
  return source
}

function textItems(value: string): Array<{ text: { content: string } }> {
  const characters = Array.from(value)
  const items: Array<{ text: { content: string } }> = []
  for (let index = 0; index < characters.length; index += 1800) {
    items.push({ text: { content: characters.slice(index, index + 1800).join("") } })
  }
  if (items.length > 100) throw new NotionNotesError("单个文本字段超过 Notion 的长度限制。")
  return items
}

export function buildPageProperties(
  action: NotionAction,
  result: Record<string, unknown>,
  source: NotionSource,
  binding: NotionSourceBinding,
): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  const titleId = getTitleProperty(source).id
  for (const field of action.outputSchema) {
    const propertyId = binding.fields[field.id]
    if (!propertyId) throw new NotionNotesError(`缺少「${field.name}」的 Notion 列映射。`)
    const value = result[field.name]
    if (value === null || value === undefined) continue
    if (field.type === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new NotionNotesError(`「${field.name}」应为数字，当前结果无法保存。`)
      }
      properties[propertyId] = { number: value }
    } else {
      if (typeof value !== "string") {
        throw new NotionNotesError(`「${field.name}」应为文本，当前结果无法保存。`)
      }
      properties[propertyId] = {
        [propertyId === titleId ? "title" : "rich_text"]: textItems(value),
      }
    }
  }
  if (!properties[titleId]) {
    properties[titleId] = { title: textItems(`${action.name} ${new Date().toLocaleString()}`) }
  }
  return properties
}

export async function saveNotionNote(input: {
  action: NotionAction
  result: Record<string, unknown>
}): Promise<{ ok: true; url: string } | { ok: false; code?: "setup_required"; message: string }> {
  const settings = await getSettings()
  if (!settings?.token) {
    return {
      ok: false,
      code: "setup_required",
      message: "请先在 Custom AI Actions 设置中连接 Notion。",
    }
  }
  try {
    const binding = await ensureSource(settings, input.action)
    const source = await syncSourceSchema(settings, input.action, binding)
    const properties = buildPageProperties(input.action, input.result, source, binding)
    const page = await notionRequest<{ id: string; url?: string }>(
      settings.token,
      "POST",
      "pages",
      {
        parent: { type: "data_source_id", data_source_id: binding.id },
        properties,
      },
    )
    return { ok: true, url: page.url ?? `https://www.notion.so/${page.id.replaceAll("-", "")}` }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "保存到 Notion 失败。" }
  }
}

export function setupNotionNotesHandlers(): void {
  onMessage("configureNotionNotes", async (message) => configureNotionNotes(message.data))

  onMessage("getNotionConnectionState", async () => {
    const settings = await getSettings()
    const connected = !!settings?.token && !!settings.databaseId
    return { connected, databaseName: connected ? (settings.databaseName ?? null) : null }
  })

  // ponytail: one queue is enough for manual saves; use per-action queues if throughput grows.
  let queue = Promise.resolve()
  onMessage("saveNotionNote", async (message) => {
    const task = queue.then(() => saveNotionNote(message.data))
    queue = task.then(
      () => undefined,
      () => undefined,
    )
    return task
  })
}
