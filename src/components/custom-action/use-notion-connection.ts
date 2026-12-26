import { atom, useAtomValue, useSetAtom } from "jotai"
import { useCallback, useEffect } from "react"
import { sendMessage } from "@/utils/message"

export interface NotionConnectionState {
  connected: boolean
  databaseName: string | null
}

interface NotionConnectionCache {
  state: NotionConnectionState | null
  inFlight: boolean
  seq: number
}

const DISCONNECTED: NotionConnectionState = { connected: false, databaseName: null }

const notionConnectionCacheAtom = atom<NotionConnectionCache>({
  state: null,
  inFlight: false,
  seq: 0,
})

async function readConnectionState(): Promise<NotionConnectionState> {
  try {
    return (await sendMessage("getNotionConnectionState")) ?? DISCONNECTED
  } catch {
    return DISCONNECTED
  }
}

const loadNotionConnectionAtom = atom(null, (get, set, force: boolean) => {
  const cache = get(notionConnectionCacheAtom)
  if (cache.inFlight && !force) return
  const seq = cache.seq + 1
  set(notionConnectionCacheAtom, { ...cache, inFlight: true, seq })
  void readConnectionState().then((state) => {
    // A forced refresh after connecting supersedes any read still in flight.
    if (get(notionConnectionCacheAtom).seq !== seq) return
    set(notionConnectionCacheAtom, { state, inFlight: false, seq })
  })
})

/**
 * Whether Notion is connected, asked of the background so the token stays
 * there, shared per Jotai store. `connected` is undefined until the first
 * answer; `refresh()` updates every subscriber at once.
 */
export function useNotionConnection() {
  const { state } = useAtomValue(notionConnectionCacheAtom)
  const load = useSetAtom(loadNotionConnectionAtom)

  useEffect(() => {
    load(false)
  }, [load])

  return {
    connected: state === null ? undefined : state.connected,
    databaseName: state?.databaseName ?? null,
    loaded: state !== null,
    refresh: useCallback(() => {
      load(true)
    }, [load]),
  }
}
