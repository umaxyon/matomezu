// 描いた線の覚え（drawn.ts）は、どの順に描いても・途中で止められても、覚えなしで描いた形と同じ物を返す
import { expect, test } from "bun:test"
import type { PortArea } from "../../../../web/src/plugins/base"
import { drawLines, linesBounds, linesDrawnPaths, newLineCache } from "../../../../web/src/plugins/items/line/drawn"
import type { PlacedLine } from "../../../../web/src/plugins/items/line/placed"
import { line } from "./line"

// b の位置だけが違うページの、形の範囲
const rectsAt = (y: number) =>
  new Map<string, PortArea>([
    ["a", { x: 0, y: 0, w: 80, h: 40 }],
    ["b", { x: 300, y, w: 80, h: 40 }],
    ["c", { x: 150, y: 60, w: 80, h: 40 }],
  ])
const LINES = [line("l", "a", "b"), line("m", "c", "b"), line("n", "a", "c")]

test("ページを覚えの数より多く行き来しても、通り道と外枠は覚えなしと同じ", () => {
  for (let round = 0; round < 2; round++)
    for (let y = 0; y < 240; y += 20) {
      const drawn = drawLines(LINES, rectsAt(y), true)
      expect(linesDrawnPaths(LINES, rectsAt(y), true).map(p => p.points)).toEqual(drawn.map(d => d.points))
      const xs = drawn.flatMap(d => d.points.map(p => p.x))
      expect(linesBounds(LINES, rectsAt(y), true)).toMatchObject({
        x: Math.min(...xs),
        w: Math.max(...xs) - Math.min(...xs),
      })
    }
})

test("途中で止められたあとに描き直しても、覚えなしと同じ", () => {
  // props を読むと投げる線。アクションの時間切れで、線を描いている途中に止められたときの代わり
  const stopping = {
    ...(LINES[1] as PlacedLine),
    props: {
      toJSON() {
        throw new Error("stopped")
      },
    },
  } as unknown as PlacedLine
  for (const next of [200, 0]) {
    const cache = newLineCache()
    drawLines(LINES, rectsAt(0), true, { cache })
    expect(() => drawLines([LINES[0]!, stopping, LINES[2]!], rectsAt(200), true, { cache })).toThrow("stopped")
    expect(drawLines(LINES, rectsAt(next), true, { cache })).toEqual(drawLines(LINES, rectsAt(next), true))
  }
})
