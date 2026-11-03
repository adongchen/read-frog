import type { ReactNode } from "react"
import type { To } from "react-router"
import { useAtomValue } from "jotai"
import { ShortcutKeyRecorder } from "@/components/shortcut-key-recorder"
import { Switch } from "@/components/ui/base-ui/switch"
import { toastManager } from "@/components/ui/base-ui/toast"
import { configAtom } from "@/utils/atoms/config"
import { i18n } from "@/utils/i18n"
import { formatHotkey } from "@/utils/os"
import { ConfigItem } from "../../components/config-item"
import { findShortcutOwner, getShortcutBindings } from "./shortcut-bindings"
import { ShortcutTitle } from "./shortcut-title"

/**
 * One recorded key combination, framed as a config item. The recorder is an `Input`, which
 * would otherwise stretch to whatever the control column happens to be — the fixed width
 * keeps every row on the page ending at the same edge.
 *
 * Keys another shortcut already has are turned down, naming that shortcut. A clash saved
 * before this check existed is flagged under the description instead.
 *
 * Without a title, the row hangs off the previous item's, as `ConfigItem` does. While the
 * shortcut's feature is switched off, `turnOn` is where its switch is (see `ShortcutTitle`).
 */
export function ShortcutConfigItem({
  id,
  title,
  description,
  shortcut,
  onChange,
  turnOn,
  doubleClickTrigger,
  onDoubleClickTriggerChange,
}: {
  id: string
  title?: ReactNode
  description?: ReactNode
  shortcut: string
  onChange: (shortcut: string) => void
  turnOn?: To
  doubleClickTrigger?: boolean
  onDoubleClickTriggerChange?: (enabled: boolean) => void
}) {
  const bindings = getShortcutBindings(useAtomValue(configAtom))
  const clash = findShortcutOwner(bindings, id, shortcut)

  return (
    <ConfigItem
      id={id}
      title={title && <ShortcutTitle title={title} turnOn={turnOn} />}
      description={
        clash ? (
          <>
            {description}
            <span className="mt-1 block text-destructive">
              {i18n.t("options.shortcuts.clash", [clash.title])}
            </span>
          </>
        ) : (
          description
        )
      }
    >
      <div className="flex w-44 flex-col gap-2">
        <ShortcutKeyRecorder
          shortcutKey={shortcut}
          onChange={(nextShortcut) => {
            const owner = findShortcutOwner(bindings, id, nextShortcut)
            if (owner) {
              toastManager.add({
                type: "error",
                title: i18n.t("options.shortcuts.taken", [formatHotkey(nextShortcut), owner.title]),
              })
              return false
            }
            onChange(nextShortcut)
            return true
          }}
          className="w-44"
        />
        {onDoubleClickTriggerChange && (
          <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-muted-foreground">
            {i18n.t("options.shortcuts.actions.doubleClickTrigger")}
            <Switch
              checked={doubleClickTrigger ?? false}
              onCheckedChange={onDoubleClickTriggerChange}
              size="sm"
            />
          </label>
        )}
      </div>
    </ConfigItem>
  )
}
