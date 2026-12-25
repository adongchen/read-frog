import type { ConnectedAppId, SaveDestination } from "@/types/config/connected-apps"
import type { SelectionToolbarCustomAction } from "@/types/config/selection-toolbar"
import {
  canSaveToConnectedApp,
  type ConnectedAppStates,
} from "@/utils/connected-apps/action-settings"

/** Which destinations are usable. Notion's answer is undefined until it has been read. */
export type SaveDestinationStates = ConnectedAppStates & { notion?: boolean }

/** Whether Anki or Maimemo, the two connected apps with per-action settings. */
export function isConnectedAppDestination(
  destination: SaveDestination,
): destination is ConnectedAppId {
  return destination !== "notebase" && destination !== "notion"
}

/**
 * Whether the action can save to `destination`. Notion counts as usable until it
 * has been read as not connected, as Maimemo does: the save then says what to set
 * up instead of the button quietly changing where it saves.
 */
export function canSaveToDestination(
  states: SaveDestinationStates,
  action: Pick<SelectionToolbarCustomAction, "outputSchema" | "anki" | "maimemo">,
  destination: SaveDestination,
): boolean {
  if (destination === "notebase") return true
  if (destination === "notion") return states.notion !== false
  return canSaveToConnectedApp(states, action, destination)
}

/** Where the action's save button saves, with Notion counted among the destinations. */
export function resolveSaveDestination(
  states: SaveDestinationStates,
  action: Pick<
    SelectionToolbarCustomAction,
    "outputSchema" | "saveDestination" | "anki" | "maimemo"
  >,
): SaveDestination {
  const destination = action.saveDestination ?? "notebase"
  return canSaveToDestination(states, action, destination) ? destination : "notebase"
}
