import type { NotionNotesSettings } from "@/utils/notion/connection"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { parseNotionDatabaseId } from "@/utils/notion/connection"
import { configureNotionNotes, saveNotionNote } from "../notion-notes"

vi.mock("@/utils/message", () => ({ onMessage: vi.fn<() => void>() }))

const action = {
  id: "reading",
  name: "语境解析",
  outputSchema: [
    { id: "phrase", name: "表达", type: "string" as const, description: "", speaking: false },
    { id: "meaning", name: "含义", type: "string" as const, description: "", speaking: false },
  ],
}

function mockNotion() {
  const reply = (value: unknown) =>
    ({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => structuredClone(value),
    }) as Response
  const sources = new Map<
    string,
    { id: string; properties: Record<string, { id: string; name: string; type: string }> }
  >([
    [
      "source-1",
      { id: "source-1", properties: { Name: { id: "title-1", name: "Name", type: "title" } } },
    ],
  ])
  const views = new Map<
    string,
    { id: string; name: string; type: string; data_source_id: string }
  >()
  const calls: Array<{ method: string; path: string; body: any }> = []
  vi.stubGlobal(
    "fetch",
    vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async (url, init) => {
      const path = new URL(url).pathname
      const method = init.method ?? "GET"
      const body = init.body ? JSON.parse(init.body as string) : null
      calls.push({ method, path, body })
      const id = path.split("/").at(-1)!
      if (path.startsWith("/v1/databases/") && method === "GET") {
        return reply({
          data_sources: [{ id: "source-1", name: "collection-1" }],
          title: [{ plain_text: "Read-Frog-Notes" }],
        })
      }
      if (path === "/v1/data_sources" && method === "POST") {
        const properties = Object.fromEntries(
          Object.entries(body.properties).map(([name, value]) => [
            name,
            { id: `id-${name}`, name, type: Object.keys(value as object)[0]! },
          ]),
        )
        const source = { id: "source-2", properties }
        sources.set(source.id, source)
        views.set("view-2", {
          id: "view-2",
          name: "New table",
          type: "table",
          data_source_id: source.id,
        })
        return reply(source)
      }
      if (path === "/v1/views" && method === "GET") {
        const sourceId = new URL(url).searchParams.get("data_source_id")
        return reply({
          results: [...views.values()].filter((view) => view.data_source_id === sourceId),
        })
      }
      if (path.startsWith("/v1/views/") && method === "PATCH") {
        const view = views.get(id)!
        view.name = body.name
        return reply(view)
      }
      if (path === "/v1/views" && method === "POST") {
        const view = {
          id: "view-2",
          name: body.name,
          type: body.type,
          data_source_id: body.data_source_id,
        }
        views.set(view.id, view)
        return reply(view)
      }
      if (path.startsWith("/v1/data_sources/") && method === "GET") {
        return reply(sources.get(id))
      }
      if (path.startsWith("/v1/data_sources/") && method === "PATCH") {
        const source = sources.get(id)!
        for (const [key, value] of Object.entries(body.properties)) {
          const existing = Object.values(source.properties).find((property) => property.id === key)
          if (existing) {
            delete source.properties[existing.name]
            existing.name = (value as { name: string }).name
            source.properties[existing.name] = existing
          } else {
            source.properties[key] = {
              id: `id-${key}`,
              name: key,
              type: Object.keys(value as object)[0]!,
            }
          }
        }
        return reply(source)
      }
      if (path === "/v1/pages" && method === "POST") {
        return reply({ id: "page-1", url: "https://notion.so/page-1" })
      }
      throw new Error(`Unexpected Notion request: ${method} ${path}`)
    }),
  )
  return { calls, sources, views }
}

beforeEach(async () => {
  vi.unstubAllGlobals()
  await fakeBrowser.storage.local.clear()
  const settings: NotionNotesSettings = {
    token: "test-token",
    databaseId: "database-1",
    existingActionId: "reading",
    existingSourceId: "source-1",
    sources: {},
  }
  await fakeBrowser.storage.local.set({ notionNotesSettings: settings })
})

describe("personal Notion notes", () => {
  it("uses the verified database title for the saved link", async () => {
    mockNotion()
    const result = await configureNotionNotes({
      token: "test-token",
      databaseUrl: "https://app.notion.com/p/3e9d7eb9e9fe80d1b198e84dcbccf80e",
      existingActionId: action.id,
    })
    expect(result).toEqual({
      ok: true,
      databaseId: "3e9d7eb9-e9fe-80d1-b198-e84dcbccf80e",
      databaseName: "Read-Frog-Notes",
    })
    const stored = await fakeBrowser.storage.local.get("notionNotesSettings")
    expect((stored.notionNotesSettings as NotionNotesSettings).databaseName).toBe("Read-Frog-Notes")
  })

  it("binds collection-1, syncs renamed fields, and keeps removed columns", async () => {
    const { calls, sources } = mockNotion()
    expect(
      await saveNotionNote({ action, result: { 表达: "turn of phrase", 含义: "meaning" } }),
    ).toEqual({
      ok: true,
      url: "https://notion.so/page-1",
    })
    expect(calls.some((call) => call.method === "POST" && call.path === "/v1/data_sources")).toBe(
      false,
    )
    expect(calls.find((call) => call.method === "PATCH")?.body.properties).toMatchObject({
      "title-1": { name: "表达" },
      含义: { rich_text: {} },
    })
    expect(calls.find((call) => call.path === "/v1/pages")?.body.properties).toMatchObject({
      "title-1": { title: [{ text: { content: "turn of phrase" } }] },
      "id-含义": { rich_text: [{ text: { content: "meaning" } }] },
    })

    const renamed = {
      ...action,
      outputSchema: [action.outputSchema[0]!, { ...action.outputSchema[1]!, name: "解释" }],
    }
    expect(
      (await saveNotionNote({ action: renamed, result: { 表达: "phrase", 解释: "definition" } }))
        .ok,
    ).toBe(true)
    expect(calls.filter((call) => call.method === "PATCH").at(-1)?.body.properties).toEqual({
      "id-含义": { name: "解释" },
    })

    const reduced = { ...action, outputSchema: [action.outputSchema[0]!] }
    expect((await saveNotionNote({ action: reduced, result: { 表达: "phrase" } })).ok).toBe(true)
    expect(sources.get("source-1")?.properties["解释"]).toBeDefined()

    delete sources.get("source-1")!.properties["解释"]
    expect(
      await saveNotionNote({ action: renamed, result: { 表达: "phrase", 解释: "definition" } }),
    ).toMatchObject({
      ok: false,
      message: expect.stringContaining("已被删除"),
    })
  })

  it("creates one independent source for a new action and writes numeric fields", async () => {
    const { calls, views } = mockNotion()
    const other = {
      id: "other",
      name: "New Action",
      outputSchema: [
        { id: "word", name: "Word", type: "string" as const, description: "", speaking: false },
        { id: "score", name: "Score", type: "number" as const, description: "", speaking: false },
      ],
    }
    expect((await saveNotionNote({ action: other, result: { Word: "hello", Score: 7 } })).ok).toBe(
      true,
    )
    expect((await saveNotionNote({ action: other, result: { Word: "world", Score: 8 } })).ok).toBe(
      true,
    )
    expect(
      calls.filter((call) => call.method === "POST" && call.path === "/v1/data_sources"),
    ).toHaveLength(1)
    expect(calls.find((call) => call.path === "/v1/data_sources")?.body.title[0].text.content).toBe(
      "New Action",
    )
    expect(calls.find((call) => call.path === "/v1/pages")?.body.properties["id-Score"]).toEqual({
      number: 7,
    })
    expect(views.get("view-2")?.name).toBe("New Action")
    const stored = await fakeBrowser.storage.local.get("notionNotesSettings")
    expect((stored.notionNotesSettings as NotionNotesSettings).sources.other?.id).toBe("source-2")
  })

  it("keeps a title property when an action has only a numeric Name field", async () => {
    const { calls } = mockNotion()
    const numeric = {
      id: "numeric",
      name: "Numbers",
      outputSchema: [
        { id: "count", name: "Name", type: "number" as const, description: "", speaking: false },
      ],
    }
    expect((await saveNotionNote({ action: numeric, result: { Name: 3 } })).ok).toBe(true)
    expect(calls.find((call) => call.path === "/v1/data_sources")?.body.properties).toEqual({
      "Name (title)": { title: {} },
      Name: { number: { format: "number" } },
    })
  })

  it("accepts the URL of the selected Notion database", () => {
    expect(
      parseNotionDatabaseId("https://app.notion.com/p/3e9d7eb9e9fe80d1b198e84dcbccf80e?v=abc"),
    ).toBe("3e9d7eb9-e9fe-80d1-b198-e84dcbccf80e")
    expect(parseNotionDatabaseId("not-a-database")).toBeNull()
  })
})
