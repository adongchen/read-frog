import { describe, expect, it } from "vitest"
import { parseAiSubtitles } from "../fetchers/youtube/ai-subtitles-parser"

describe("parseAiSubtitles", () => {
  it("keeps one fragment per timed-text segment with non-overlapping ends", () => {
    const result = parseAiSubtitles([
      {
        tStartMs: 0,
        dDurationMs: 4000,
        segs: [{ utf8: "so" }, { utf8: " here", tOffsetMs: 400 }, { utf8: " we", tOffsetMs: 800 }],
      },
      {
        tStartMs: 2000,
        dDurationMs: 4000,
        segs: [{ utf8: "go" }, { utf8: " again", tOffsetMs: 400 }],
      },
    ])

    expect(result).toEqual([
      { text: "so", start: 0, end: 400 },
      { text: "here", start: 400, end: 800 },
      { text: "we", start: 800, end: 2000 },
      { text: "go", start: 2000, end: 2400 },
      { text: "again", start: 2400, end: 6000 },
    ])
  })

  it("leaves single-segment human cues intact for AI retiming", () => {
    expect(
      parseAiSubtitles([
        { tStartMs: 0, dDurationMs: 500, segs: [{ utf8: "I agree." }] },
        { tStartMs: 500, dDurationMs: 500, segs: [{ utf8: "It is true." }] },
      ]),
    ).toEqual([
      { text: "I agree.", start: 0, end: 500 },
      { text: "It is true.", start: 500, end: 1000 },
    ])
  })
})
