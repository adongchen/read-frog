import type { YoutubeTimedText } from "./types"
import type { SubtitlesFragment } from "@/utils/subtitles/types"

const WHITESPACE_PATTERN = /\s+/g

/**
 * Upstream's per-segment parser for AI segmentation, which retimes cues from
 * the fragments it is given. Fork's `parseStandardSubtitles` joins an event's
 * segments into one line with `words` for the rule pipeline; keep both by only
 * using this per-segment shape on the AI branch.
 */
export function parseAiSubtitles(events: YoutubeTimedText[] = []): SubtitlesFragment[] {
  const segments: SubtitlesFragment[] = []
  let buffer: SubtitlesFragment | null = null

  events.forEach(({ segs = [], tStartMs, dDurationMs = 0 }) => {
    segs.forEach(({ utf8, tOffsetMs = 0 }, segIndex) => {
      const text = utf8.trim().replace(WHITESPACE_PATTERN, " ")
      const start = tStartMs + tOffsetMs

      if (buffer) {
        if (!buffer.end || buffer.end > start) {
          buffer.end = start
        }
        segments.push(buffer)
        buffer = null
      }

      buffer = {
        text,
        start,
        end: 0,
      }

      if (segIndex === segs.length - 1) {
        buffer.end = tStartMs + dDurationMs
      }
    })
  })

  if (buffer) {
    segments.push(buffer)
  }
  return segments
}
