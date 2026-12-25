import { useEffect, useState } from "react"
import { sendMessage } from "@/utils/message"

export interface NotionConnectionState {
  connected: boolean
  databaseName: string | null
}

const DISCONNECTED: NotionConnectionState = { connected: false, databaseName: null }

async function readConnectionState(): Promise<NotionConnectionState> {
  try {
    return (await sendMessage("getNotionConnectionState")) ?? DISCONNECTED
  } catch {
    return DISCONNECTED
  }
}

/**
 * Whether Notion is connected, asked of the background so the token stays
 * there. `connected` is undefined until the first answer.
 */
export function useNotionConnection() {
  const [state, setState] = useState<NotionConnectionState | null>(null)

  useEffect(() => {
    let active = true
    void readConnectionState().then((next) => {
      if (active) setState(next)
    })
    return () => {
      active = false
    }
  }, [])

  return {
    connected: state === null ? undefined : state.connected,
    databaseName: state?.databaseName ?? null,
    loaded: state !== null,
    refresh: () => {
      void readConnectionState().then(setState)
    },
  }
}
