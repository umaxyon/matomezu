// ノートのページを AI に見せる形（ページの JSON の drawn。base の aiDrawn）: ビューと同じ行を、新しい順に短い形で。字数と上限は行を書くアクションが断るときに伝えるので、ここでは字数だけ。
// 日数はホストの暦で数える
import type { AiDrawn, AiDrawnDef } from "../../base"
import { daysAgo, linesOfPage, NOTE_LINE, type NoteLine, noteCharsOf } from "./line"

const lineForAi = (line: NoteLine, now: Date) => ({ id: line.id, daysAgo: daysAgo(line.at, now), text: line.text })

// ページの行 lines（新しい順）を、時点 now で AI に見せる形に
function aiDrawnOfLines(lines: readonly NoteLine[], now: Date): AiDrawn {
  const shown = lines.map(l => lineForAi(l, now))
  const all = { characters: noteCharsOf(lines), lines: shown }
  return { all, outline: all, items: new Map(shown.map(l => [l.id, l])) }
}

export const NOTE_AI_DRAWN: AiDrawnDef = {
  aiDescription:
    "The lines of the workroom note or operations note, newest first: {characters, lines: [{id, daysAgo, text}]}: characters, its characters (counted toward its limit); daysAgo, days since the line was written or changed. With item, a line's id gives that line.",
  readsOf: () => [NOTE_LINE.id],
  drawnOf: (_catalog, _entry, read, page) => aiDrawnOfLines(linesOfPage(read, page.id), new Date()),
}
