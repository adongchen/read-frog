// @vitest-environment jsdom
import type { Config } from "@/types/config/config"
import { render } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { configAtom } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { BUILT_IN_DICTIONARY_ACTION_ID } from "@/utils/constants/custom-action"
import { patchSelectionToolbarAction } from "@/utils/custom-actions"
import { SelectionCustomActionProvider } from "../provider"

const useSelectionDoubleClickMock = vi.fn<(actionIds: string[], run: unknown) => void>()

vi.mock("@/components/custom-action/custom-action-panel", () => ({
  CustomActionPanel: {
    Root: () => null,
    Header: () => null,
    Body: () => null,
    Footer: () => null,
    ProviderSelect: () => null,
  },
}))
vi.mock("@/components/custom-action/save-to-notebase-dialog-host", () => ({
  SaveToNotebaseDialogHost: () => null,
}))
vi.mock("@/components/ui/selection-popover", () => ({
  SelectionPopover: {
    Root: () => null,
    Content: () => null,
  },
}))
vi.mock("@/components/ui/selection-popover/review-due-tab", () => ({
  ReviewDueTab: () => null,
}))
vi.mock("@/utils/message", () => ({
  onMessage: () => () => {},
}))
vi.mock("../../use-selection-open-request", () => ({
  useSelectionOpenRequestResolver: () => ({
    resolveContextMenuOpenRequest: () => null,
    resolveShortcutOpenRequest: () => null,
    resolveToolbarOpenRequest: () => null,
  }),
}))
vi.mock("../../use-selection-shortcuts", () => ({
  useSelectionShortcuts: () => {},
  useSelectionDoubleClick: (actionIds: string[], run: unknown) =>
    useSelectionDoubleClickMock(actionIds, run),
}))

function createConfigWithDoubleClickAction(overrides: {
  customActionsEnabled?: boolean
  selectionToolbarEnabled?: boolean
}): { config: Config; actionId: string } {
  const config = structuredClone(DEFAULT_CONFIG)
  config.selectionToolbar = patchSelectionToolbarAction(
    config.selectionToolbar,
    BUILT_IN_DICTIONARY_ACTION_ID,
    { enabled: true, doubleClickTrigger: true },
  )
  if (overrides.customActionsEnabled !== undefined) {
    config.customActions.enabled = overrides.customActionsEnabled
  }
  if (overrides.selectionToolbarEnabled !== undefined) {
    config.selectionToolbar.enabled = overrides.selectionToolbarEnabled
  }
  return { config, actionId: BUILT_IN_DICTIONARY_ACTION_ID }
}

describe("SelectionCustomActionProvider double-click Simple Mode guard", () => {
  beforeEach(() => {
    useSelectionDoubleClickMock.mockReset()
  })

  // Guards against double-click triggers bypassing Simple Mode switches after upstream merges.
  it("registers double-click actions when enabled and clears them when Simple Mode disables customActions or selectionToolbar", () => {
    const { config: enabledConfig, actionId } = createConfigWithDoubleClickAction({
      customActionsEnabled: true,
      selectionToolbarEnabled: true,
    })
    const enabledStore = createStore()
    enabledStore.set(configAtom, enabledConfig)
    const { unmount } = render(
      <Provider store={enabledStore}>
        <SelectionCustomActionProvider>
          <div />
        </SelectionCustomActionProvider>
      </Provider>,
    )
    expect(useSelectionDoubleClickMock).toHaveBeenLastCalledWith([actionId], expect.any(Function))
    unmount()

    for (const disabledOverrides of [
      { customActionsEnabled: false, selectionToolbarEnabled: true },
      { customActionsEnabled: true, selectionToolbarEnabled: false },
    ]) {
      const { config: disabledConfig } = createConfigWithDoubleClickAction(disabledOverrides)
      const disabledStore = createStore()
      disabledStore.set(configAtom, disabledConfig)
      const view = render(
        <Provider store={disabledStore}>
          <SelectionCustomActionProvider>
            <div />
          </SelectionCustomActionProvider>
        </Provider>,
      )
      expect(useSelectionDoubleClickMock).toHaveBeenLastCalledWith([], expect.any(Function))
      view.unmount()
    }
  })
})
