import type { SubtitlesFragment, SubtitleWord } from "../../../types"
import type { YoutubeTimedText } from "../types"

const ZERO_WIDTH_SPACE_PATTERN = /\u200B/g
const WHITESPACE_PATTERN = /\s+/g
const LEADING_CHEVRON_PATTERN = /^>>\s*/
const CHEVRON_PATTERN = />>/g
const MIN_DURATION_MS = 1000

function cleanText(text: string): string {
  return text
    .replace(ZERO_WIDTH_SPACE_PATTERN, "")
    .replace(LEADING_CHEVRON_PATTERN, "")
    .replace(CHEVRON_PATTERN, " ")
    .replace(WHITESPACE_PATTERN, " ")
    .trim()
}

/**
 * Parse standard format subtitles
 */
export function parseStandardSubtitles(events: YoutubeTimedText[] = []): SubtitlesFragment[] {
  const result: SubtitlesFragment[] = []

  for (let i = 0; i < events.length; i++) {
    const event = events[i]!
    const segs = event.segs ?? []
    if (segs.length === 0) continue

    const rawText = segs.map((s) => s.utf8 || "").join("")
    const text = cleanText(rawText)
    if (!text) continue

    const start = event.tStartMs
    let end = start + (event.dDurationMs ?? 0)

    // Extract word-level timestamps only if actual offsets exist
    const hasWordOffsets = segs.some((s) => typeof s.tOffsetMs === "number" && s.tOffsetMs > 0)
    const words: SubtitleWord[] = []
    if (hasWordOffsets) {
      for (const seg of segs) {
        const segText = cleanText(seg.utf8 || "")
        if (segText) {
          words.push({
            text: segText,
            start: start + (seg.tOffsetMs || 0),
          })
        }
      }
    }

    const last = result.at(-1)

    // If identical text to previous fragment, extend duration
    if (last?.text === text) {
      last.end = Math.max(last.end, end)
      continue
    }

    // If this event has the exact same start time as the previous one,
    // they are simultaneous lines from the same subtitle display cue:
    // merge them together rather than collapsing the previous one to duration 0.
    if (last?.start === start) {
      last.text = `${last.text} ${text}`.trim()
      last.end = Math.max(last.end, end)
      if (words.length > 0) {
        last.words = [...(last.words ?? []), ...words]
      }
      continue
    }

    // If previous fragment overlaps with current start, clamp previous end
    if (last && last.end > start) {
      last.end = start
    }

    // Ensure valid duration
    if (end <= start) {
      const nextEvent = events[i + 1]
      if (nextEvent && nextEvent.tStartMs > start) {
        end = nextEvent.tStartMs
      } else {
        end = start + MIN_DURATION_MS
      }
    }

    result.push({
      text,
      start,
      end,
      ...(words.length > 0 ? { words } : {}),
    })
  }

  return result
}
