import type { HotkeyChord } from "@tanstack/hotkeys"
import type { SelectionSession } from "./atoms"
import { matchesKeyboardEvent } from "@tanstack/hotkeys"
import { useAtomValue } from "jotai"
import { use, useEffect, useEffectEvent } from "react"
import { SELECTION_SHORTCUT_CLAIMED_EVENT } from "@/utils/constants/selection"
import { ShadowWrapperContext } from "@/utils/react-shadow-host/create-shadow-host"
import { isShortcutEmpty, isValidShortcut } from "@/utils/shortcut"
import { buildContextSnapshot, readSelectionSnapshot } from "../utils"
import { createSelectionSession, selectionSessionAtom } from "./atoms"

function isEditable(element: Element | null) {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement ||
    (element instanceof HTMLElement && element.isContentEditable)
  )
}

// Whether a node is in the toolbar's own UI, through any shadow root nested in
// that UI, as a custom action's card renders in one. On a page the UI is the
// shadow root `wrapper` is in; in the side panel, which is the extension's own
// page, the UI is drawn in the panel's document, all of it under `wrapper`.
function isInOwnUi(node: Node | null, wrapper: HTMLElement | null) {
  if (!wrapper) {
    return false
  }
  const ownRoot = wrapper.getRootNode()
  const inShadowRoot = ownRoot instanceof ShadowRoot
  let current = node
  while (current) {
    const root = current.getRootNode()
    if (inShadowRoot ? root === ownRoot : wrapper.contains(current)) {
      return true
    }
    current = root instanceof ShadowRoot ? root.host : null
  }
  return false
}

// Typing in a field of the toolbar's own UI (a dialog over the page, say):
// the page's selection is still held there, but the keys are the user's text.
// The field can sit in a shadow root nested in that UI (a custom action's
// card), where the root's own activeElement is only the nested host.
function isTypingInOwnUi(wrapper: HTMLElement | null) {
  const root = wrapper?.getRootNode()
  let focused =
    root instanceof ShadowRoot
      ? root.activeElement
      : wrapper?.contains(document.activeElement)
        ? document.activeElement
        : null
  while (focused?.shadowRoot?.activeElement) {
    focused = focused.shadowRoot.activeElement
  }
  return isEditable(focused)
}

// The page's selection as it is when the key is pressed. The toolbar records one only on
// mouseup, so a selection made or changed with the keyboard (Shift+Arrow, Ctrl+A) is read
// here. A selection in the toolbar's own UI is not the page's: null.
function readLiveSelectionSession(wrapper: HTMLElement | null): SelectionSession | null {
  const selection = window.getSelection()
  if (isInOwnUi(selection?.anchorNode ?? null, wrapper)) {
    return null
  }
  const snapshot = readSelectionSnapshot(selection)
  return snapshot ? createSelectionSession(snapshot, buildContextSnapshot(snapshot)) : null
}

/**
 * Runs the first of these commands that accepts the selection a double-click just made. Only the
 * page's live selection counts: a double-click that leaves none (on blank space) runs nothing, and
 * one inside the extension's own UI is ignored. The page still gets the event, since the browser's
 * own word selection and the page's handlers are not Read Frog's to block.
 */
export function useSelectionDoubleClick(
  actionIds: string[],
  run: (id: string, session: SelectionSession | null) => boolean,
) {
  const wrapper = use(ShadowWrapperContext)
  const onRun = useEffectEvent((id: string, session: SelectionSession | null) => run(id, session))
  const actionIdsKey = JSON.stringify(actionIds)

  useEffect(() => {
    const enabledIds = JSON.parse(actionIdsKey) as string[]
    if (enabledIds.length === 0) {
      return undefined
    }

    const handleDoubleClick = (event: MouseEvent) => {
      // The target is retargeted to the shadow host at `document`; the path has the real node.
      if (
        event.button !== 0 ||
        event.composedPath().some((node) => node instanceof Node && isInOwnUi(node, wrapper))
      ) {
        return
      }
      // The toolbar opens itself in a frame scheduled on the second mouseup. Queued after it, the
      // action's popover is the last word: it closes the toolbar rather than the other way round.
      requestAnimationFrame(() => {
        const session = readLiveSelectionSession(wrapper)
        if (session) {
          enabledIds.some((id) => onRun(id, session))
        }
      })
    }

    document.addEventListener("dblclick", handleDoubleClick, { capture: true })
    return () => document.removeEventListener("dblclick", handleDoubleClick, { capture: true })
  }, [actionIdsKey, wrapper])
}

/**
 * Binds keys to commands on the current selection, as `{ [id]: shortcut }`; `run` gets the id
 * of the key pressed and the selection to act on, and says whether it did anything.
 *
 * A key claims the keystroke only when its command ran: with nothing selected (or the command
 * switched off) the page gets the key as if Read Frog had no shortcut on it, which keeps a
 * clash with a site's own shortcut to the moments the user meant ours. The keys also work in
 * the page's text fields — a selection made there is one to act on too (Improve Writing is
 * mostly used on it) — and in the side panel's (Chat's and Translate's boxes), but not in the
 * toolbar's own (its cards and dialogs).
 *
 * The selection is the one on the page when the key is pressed, however it was made; when
 * there is none (the toolbar's own popup took the focus, say), the one the toolbar last
 * recorded.
 *
 * The listener is on `window` in the capture phase, ahead of the page's own: a claimed key
 * never reaches an editor's handler on the field, its ancestors or `document`. A held key's
 * repeats follow its first press: a claimed key's are kept from the page too but run nothing
 * (holding it does not toggle reading over and over), a key left to the page stays the page's.
 */
export function useSelectionShortcuts(
  shortcuts: Record<string, string | undefined>,
  run: (id: string, session: SelectionSession | null) => boolean,
) {
  const recordedSession = useAtomValue(selectionSessionAtom)
  const wrapper = use(ShadowWrapperContext)
  const onRun = useEffectEvent((id: string) =>
    run(id, readLiveSelectionSession(wrapper) ?? recordedSession),
  )
  const isTyping = useEffectEvent(() => isTypingInOwnUi(wrapper))
  const bindings = Object.entries(shortcuts).filter(
    (entry): entry is [string, string] => !isShortcutEmpty(entry[1]) && isValidShortcut(entry[1]!),
  )
  const bindingsKey = JSON.stringify(bindings)

  useEffect(() => {
    const keyBindings = JSON.parse(bindingsKey) as [string, string][]
    if (keyBindings.length === 0) {
      return undefined
    }

    // The key the last press claimed, while it is held.
    let claimed: { code: string; shortcut: string } | null = null

    const handleKeydown = (event: KeyboardEvent) => {
      if (event.repeat) {
        if (
          claimed &&
          event.code === claimed.code &&
          matchesKeyboardEvent(event, claimed.shortcut as HotkeyChord)
        ) {
          event.preventDefault()
          event.stopImmediatePropagation()
        }
        return
      }
      claimed = null
      if (isTyping()) {
        return
      }
      const binding = keyBindings.find(([, shortcut]) =>
        matchesKeyboardEvent(event, shortcut as HotkeyChord),
      )
      if (!binding || !onRun(binding[0])) {
        return
      }
      claimed = { code: event.code, shortcut: binding[1] }
      event.preventDefault()
      event.stopImmediatePropagation()
      // The key no longer reaches the paragraph hotkey's listener: tell it.
      window.dispatchEvent(new Event(SELECTION_SHORTCUT_CLAIMED_EVENT))
    }

    const handleKeyup = (event: KeyboardEvent) => {
      if (event.code === claimed?.code) {
        claimed = null
      }
    }

    window.addEventListener("keydown", handleKeydown, { capture: true })
    window.addEventListener("keyup", handleKeyup, { capture: true })
    return () => {
      window.removeEventListener("keydown", handleKeydown, { capture: true })
      window.removeEventListener("keyup", handleKeyup, { capture: true })
    }
  }, [bindingsKey])
}
