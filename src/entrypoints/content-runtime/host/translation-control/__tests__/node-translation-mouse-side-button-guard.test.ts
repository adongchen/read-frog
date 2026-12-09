// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { registerNodeTranslationTriggerListeners } from "../node-translation-trigger"

const findNearestAncestorBlockNodeAtMock = vi.fn<(...args: unknown[]) => Element | null>()

vi.mock("@/utils/host/dom/find", () => ({
  findNearestAncestorBlockNodeAt: (...args: unknown[]) =>
    findNearestAncestorBlockNodeAtMock(...args),
}))

async function flushMicrotasks() {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe("node-translation mouse side button Simple Mode guard", () => {
  let teardown: (() => void) | null = null

  beforeEach(() => {
    findNearestAncestorBlockNodeAtMock.mockReset()
    findNearestAncestorBlockNodeAtMock.mockReturnValue(document.createElement("p"))
  })

  afterEach(() => {
    teardown?.()
    teardown = null
  })

  // Guards against mouse side-button hotkeys firing when Simple Mode turns off pageTranslation.
  it("ignores mouse side button when pageTranslation is disabled in Simple Mode", async () => {
    const config: Config = structuredClone(DEFAULT_CONFIG)
    config.pageTranslation.enabled = false
    config.pageTranslation.node.enabled = true
    config.pageTranslation.node.hotkey = "mouseBack"

    const onTrigger = vi.fn<(...args: unknown[]) => void>()
    teardown = registerNodeTranslationTriggerListeners({
      getConfig: () => Promise.resolve(config),
      onTrigger,
    })

    const target = document.createElement("p")
    document.body.append(target)

    target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, clientX: 40, clientY: 40 }))
    await flushMicrotasks()
    const down = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 3,
      clientX: 40,
      clientY: 40,
    })
    const up = new MouseEvent("mouseup", {
      bubbles: true,
      cancelable: true,
      button: 3,
      clientX: 40,
      clientY: 40,
    })
    const aux = new MouseEvent("auxclick", {
      bubbles: true,
      cancelable: true,
      button: 3,
      clientX: 40,
      clientY: 40,
    })

    target.dispatchEvent(down)
    await flushMicrotasks()
    target.dispatchEvent(up)
    await flushMicrotasks()
    target.dispatchEvent(aux)
    await flushMicrotasks()

    expect(onTrigger).not.toHaveBeenCalled()
    expect(down.defaultPrevented).toBe(false)
    expect(up.defaultPrevented).toBe(false)
    expect(aux.defaultPrevented).toBe(false)

    target.remove()
  })
})
