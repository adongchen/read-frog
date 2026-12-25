import { describe, expect, it } from "vitest"
import {
  canSaveToDestination,
  isConnectedAppDestination,
  resolveSaveDestination,
} from "../save-destination"

const action = { outputSchema: [] }

function states(notion: boolean | undefined, anki = false, maimemo = false) {
  return { anki, maimemo, notion }
}

describe("Notion as a save destination", () => {
  it("counts Notion as usable until it is read as not connected", () => {
    expect(canSaveToDestination(states(undefined), action, "notion")).toBe(true)
    expect(canSaveToDestination(states(true), action, "notion")).toBe(true)
    expect(canSaveToDestination(states(false), action, "notion")).toBe(false)
  })

  it("keeps a Notion default while connected, and falls back to the Notebase once not", () => {
    const notionAction = { ...action, saveDestination: "notion" as const }
    expect(resolveSaveDestination(states(true), notionAction)).toBe("notion")
    expect(resolveSaveDestination(states(undefined), notionAction)).toBe("notion")
    expect(resolveSaveDestination(states(false), notionAction)).toBe("notebase")
  })

  it("leaves the Notebase and the connected apps as they were", () => {
    expect(resolveSaveDestination(states(false), action)).toBe("notebase")
    expect(isConnectedAppDestination("anki")).toBe(true)
    expect(isConnectedAppDestination("maimemo")).toBe(true)
    expect(isConnectedAppDestination("notion")).toBe(false)
    expect(isConnectedAppDestination("notebase")).toBe(false)
  })
})
