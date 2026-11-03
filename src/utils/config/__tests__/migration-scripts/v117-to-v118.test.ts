import { describe, expect, it } from "vitest"
import { configSchema } from "@/types/config/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { migrate } from "../../migration-scripts/v117-to-v118"

describe("v117-to-v118 migration", () => {
  it("changes nothing: v118 only allows a new optional flag", () => {
    const config = {
      selectionToolbar: { builtInActions: { dictionary: { enabled: true, providerId: "p" } } },
    }

    expect(migrate(config)).toBe(config)
  })

  it("leaves every action's double-click trigger off", () => {
    const migrated = configSchema.parse(migrate(structuredClone(DEFAULT_CONFIG)))
    const { builtInActions, customActions } = migrated.selectionToolbar

    expect(Object.values(builtInActions).every((state) => !state.doubleClickTrigger)).toBe(true)
    expect(customActions.every((action) => !action.doubleClickTrigger)).toBe(true)
  })

  it("keeps the flag a v118 config already carries", () => {
    const config = structuredClone(DEFAULT_CONFIG)
    config.selectionToolbar.builtInActions.dictionary.doubleClickTrigger = true

    const migrated = configSchema.parse(migrate(config))

    expect(migrated.selectionToolbar.builtInActions.dictionary.doubleClickTrigger).toBe(true)
  })
})
