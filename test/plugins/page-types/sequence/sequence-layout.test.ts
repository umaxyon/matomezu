// シーケンス図の並べ方（plugins/page-types/sequence/layout.ts）と処理バー（activation.ts）
import { expect, test } from "bun:test"
import { NO_GROW } from "../../../../web/src/plugins/base/place/grow"
import { BAR_SHIFT, barsOf, SHORT_BAR } from "../../../../web/src/plugins/page-types/sequence/activation"
import {
  type LayoutOptions,
  layoutSequence,
  MARGIN,
  type SequenceLayout,
} from "../../../../web/src/plugins/page-types/sequence/layout"
import { flatSteps, isArrow, type Sequence, type Step } from "../../../../web/src/plugins/page-types/sequence/steps"

const PAPER = { w: 794, h: 1123 }
const arrow = (kind: "call" | "reply", id: string, from: string, to: string, caption = id): Step => ({
  kind,
  id,
  from,
  to,
  caption,
})
const call = (id: string, from: string, to: string, caption?: string) => arrow("call", id, from, to, caption)
const reply = (id: string, from: string, to: string, caption?: string) => arrow("reply", id, from, to, caption)
const of = (names: string[], steps: Step[]): Sequence => ({
  lifelines: names.map(id => ({ id, caption: id })),
  steps,
})
const lay = (data: Sequence, more: Partial<LayoutOptions> = {}) =>
  layoutSequence(data, { paper: PAPER, grow: NO_GROW, numbers: false, pictureSize: () => ({ w: 60, h: 56 }), ...more })
// 矢印を上から 100・200… に置いたときの処理バー
const bars = (steps: Step[]) =>
  barsOf(
    steps,
    new Map(
      flatSteps(steps)
        .filter(isArrow)
        .map((s, i) => [s.id, (i + 1) * 100]),
    ),
  )
const gap = (l: SequenceLayout, i: number) => (l.heads[i + 1]?.cx ?? 0) - (l.heads[i]?.cx ?? 0)

test("処理バーは呼び出しから対の返事まで。返事が無ければ、自分が送る最後の矢印まで（送らなければ短い棒）", () => {
  expect(bars([call("1", "a", "b"), call("2", "b", "c"), reply("3", "c", "b"), reply("4", "b", "a")])).toEqual([
    { step: "1", lifeline: "b", top: 100, bottom: 400, level: 0 },
    { step: "2", lifeline: "c", top: 200, bottom: 300, level: 0 },
  ])
  expect(bars([call("1", "a", "b"), call("2", "b", "c"), call("3", "a", "b")]).map(b => b.bottom)).toEqual([
    200,
    200 + SHORT_BAR,
    300 + SHORT_BAR,
  ])
})

test("処理中に自分を呼ぶと、短い棒が右へずれて重なる。自分への返事があればそこまで", () => {
  const short = bars([call("1", "a", "b"), call("2", "b", "b"), reply("3", "b", "a")])
  expect(short[1]).toEqual({ step: "2", lifeline: "b", top: 200, bottom: 200 + SHORT_BAR, level: 1 })
  const long = bars([call("1", "a", "b"), call("2", "b", "b"), reply("3", "b", "b"), reply("4", "b", "a")])
  expect(long[1]).toMatchObject({ top: 200, bottom: 300, level: 1 })
  expect(long[0]).toMatchObject({ bottom: 400, level: 0 })
})

test("処理中にほかから呼ばれても重なる。同じ相手からの重なる呼び出しは、後の物から返事と対にする", () => {
  const other = bars([call("1", "a", "b"), call("2", "c", "b"), reply("3", "b", "c"), reply("4", "b", "a")])
  expect(other.map(b => [b.bottom, b.level])).toEqual([
    [400, 0],
    [300, 1],
  ])
  const same = bars([call("1", "a", "b"), call("2", "a", "b"), reply("3", "b", "a"), reply("4", "b", "a")])
  expect(same.map(b => b.bottom)).toEqual([400, 300])
})

test("分岐のどちらでも返すなら、下の返事まで。片方だけで返しても、呼び出しは閉じる", () => {
  const alt = (a: Step[], b: Step[]): Step => ({
    kind: "alt",
    id: "x",
    sections: [
      { id: "x1", caption: "", steps: a },
      { id: "x2", caption: "", steps: b },
    ],
  })
  expect(bars([call("1", "a", "b"), alt([reply("2", "b", "a")], [reply("3", "b", "a")])])[0]?.bottom).toBe(300)
  const one = bars([call("1", "a", "b"), alt([reply("2", "b", "a")], []), call("3", "a", "b"), reply("4", "b", "a")])
  expect(one.map(b => [b.top, b.bottom, b.level])).toEqual([
    [100, 200, 0],
    [300, 400, 0],
  ])
})

test("列の間隔は字の幅で広がり、字は 2 本の線の間に入る。離れた 2 本の長い字は、間の列に配る", () => {
  const long = "とても長い呼び出しの名前をここに書く"
  const near = lay(of(["a", "b", "c"], [call("1", "a", "b", long)]))
  expect(gap(near, 0)).toBeGreaterThan(gap(near, 1))
  const text = near.arrows[0]?.text
  expect(text?.x).toBeGreaterThan(near.heads[0]?.cx ?? 0)
  expect((text?.x ?? 0) + (text?.w ?? 0)).toBeLessThan(near.heads[1]?.cx ?? 0)
  const far = lay(of(["a", "b", "c"], [call("1", "a", "c", long)]))
  expect(gap(far, 0)).toBeCloseTo(gap(far, 1))
})

test("紙の幅に入らなければ字を折り返して詰め、それでも入らなければ横にあふれる。下へも同じ", () => {
  const names = ["a", "b", "c", "d", "e"]
  const text = "とても長い呼び出しの名前をここに書く"
  const steps = names.slice(1).map((n, i) => call(n, names[i] ?? "", n, text))
  const packed = lay(of(names, steps))
  expect(packed.overflow).toBe("none")
  expect(packed.arrows[0]?.lines.length).toBeGreaterThan(1)
  const many = Array.from({ length: 12 }, (_, i) => `n${i}`)
  expect(lay(of(many, [])).overflow).toBe("width")
  const down = Array.from({ length: 60 }, (_, i) => call(`s${i}`, "a", "b"))
  expect(lay(of(["a", "b"], down)).overflow).toBe("height")
  const grow = { left: false, right: true, up: false, down: true }
  expect(lay(of(["a", "b"], down), { grow }).overflow).toBe("none")
})

test("図は紙の横の真ん中。矢印の端は処理バーの縁に付く", () => {
  const l = lay(of(["a", "b"], [call("1", "a", "b"), call("2", "b", "b"), reply("3", "b", "a")]))
  expect(l.extent.x + l.extent.w / 2).toBeCloseTo(PAPER.w / 2, 0)
  expect(l.arrows[0]?.x2).toBeLessThan(l.heads[1]?.cx ?? 0)
  // 自分への矢印は、重ねた短い棒の右の縁に戻る
  expect((l.arrows[1]?.x2 ?? 0) - (l.arrows[1]?.x1 ?? 0)).toBe(BAR_SHIFT)
})

test("囲みは中の行を全部含み、中の囲みは内へ寄る。空の区切りにも置く所がある", () => {
  const inner: Step = { kind: "loop", id: "in", caption: "3 回", steps: [call("1", "a", "b")] }
  const l = lay(
    of(
      ["a", "b"],
      [
        {
          kind: "alt",
          id: "x",
          sections: [
            { id: "x1", caption: "合う", steps: [inner] },
            { id: "x2", caption: "", steps: [] },
          ],
        },
      ],
    ),
  )
  const [a, b] = [l.blocks.find(x => x.id === "in"), l.blocks.find(x => x.id === "x")]
  if (!a || !b) throw new Error("no block")
  expect(a.x).toBeGreaterThan(b.x)
  expect(a.x + a.w).toBeLessThan(b.x + b.w)
  expect(a.y + a.h).toBeLessThan((b.sections[1]?.y ?? 0) + 1)
  expect(l.arrows[0]?.y).toBeLessThan(a.y + a.h)
  expect(l.slots.some(s => s.into === "x2" && s.index === 0)).toBe(true)
})

test("改ページ: 境目をまたぐ行は次の印刷区画へ送る。名前の箱を出すなら、その場所を空ける", () => {
  const data = of(
    ["a", "b"],
    Array.from({ length: 60 }, (_, i) => call(`s${i}`, "a", "b")),
  )
  const grow = { left: false, right: true, up: false, down: true }
  for (const repeat of [true, false]) {
    const l = lay(data, { grow, breaks: { repeat } })
    for (const a of l.arrows) expect(Math.floor(a.text.y / PAPER.h)).toBe(Math.floor((a.y + 5) / PAPER.h))
    expect(l.repeats).toEqual(repeat ? [PAPER.h + MARGIN, PAPER.h * 2 + MARGIN] : [])
    const first = l.arrows.find(a => a.text.y > PAPER.h)?.text.y ?? 0
    if (repeat) expect(first).toBeGreaterThan(PAPER.h + MARGIN + (l.heads[0]?.h ?? 0))
    else expect(first).toBe(PAPER.h + MARGIN)
  }
})

test("改ページ: 入れ子の囲みが境目で閉じても、次の印刷区画に名前の箱が出て、行も囲みの下の辺もその下に来る", () => {
  const grow = { left: false, right: true, up: false, down: true }
  const some = (name: string, n: number) => Array.from({ length: n }, (_, i) => call(`${name}${i}`, "a", "b"))
  const nest = (depth: number): Step =>
    depth === 0 ? call("in", "a", "b") : { kind: "loop", id: `l${depth}`, caption: "", steps: [nest(depth - 1)] }
  for (const depth of [1, 2, 3])
    for (let before = 15; before <= 27; before++) {
      const steps = [...some("p", before), nest(depth), ...some("q", 14)]
      const l = lay(of(["a", "b"], steps), { grow, breaks: { repeat: true } })
      const under = PAPER.h + MARGIN + (l.heads[0]?.h ?? 0)
      const clear = (y: number) => y <= PAPER.h || y > under
      expect(l.repeats).toEqual([PAPER.h + MARGIN])
      for (const a of l.arrows) expect(clear(a.text.y)).toBe(true)
      for (const b of l.blocks) expect(clear(b.y + b.h)).toBe(true)
    }
})

test("番号を振ると字の頭に付く", () => {
  const l = lay(of(["a", "b"], [call("1", "a", "b", "送る")]), { numbers: true })
  expect(l.arrows[0]?.lines[0]?.runs.map(r => r.text).join("")).toBe("1. 送る")
})

test("1 本に付けた補足は、どのライフラインでも、どんなに長くても、隣の縦の線にかからず、図の左右の端からも出ない", () => {
  const names = ["a", "b", "c", "d", "e"]
  for (const count of [2, 3, 5])
    for (const length of [1, 12, 40, 120])
      for (const from of names.slice(0, count)) {
        const remark: Step = { kind: "remark", id: "r", from, caption: "字".repeat(length) }
        const l = lay(of(names.slice(0, count), [call("s", "a", "b"), remark]))
        const r = l.remarks[0]!
        for (const h of l.heads) if (h.id !== from) expect(h.cx > r.x && h.cx < r.x + r.w).toBe(false)
        expect(r.x).toBeGreaterThanOrEqual(MARGIN)
        expect(r.x + r.w).toBeLessThanOrEqual(PAPER.w - MARGIN)
      }
})

test("1 本に付けた補足が 3 行で収まらなければ間を広げる。広げるのは紙 1 枚の幅に収まる間だけで、右へ増える紙でも紙をまたがせない", () => {
  const names = ["a", "b", "c", "d", "e", "f"]
  const right = { left: false, right: true, up: false, down: true }
  const note = (from: string, length: number): Step => ({
    kind: "remark",
    id: from,
    from,
    caption: "字".repeat(length),
  })
  const three = (length: number) => lay(of(["a", "b", "c"], [note("b", length)]))
  expect(gap(three(30), 0)).toBe(gap(three(1), 0))
  expect(gap(three(50), 0)).toBeGreaterThan(gap(three(1), 0))
  expect(three(50).remarks[0]!.lines).toHaveLength(3)
  for (const grow of [NO_GROW, right] as const)
    for (let count = 2; count <= 6; count++) {
      const l = lay(
        of(
          names.slice(0, count),
          names.slice(0, count).map(n => note(n, 70)),
        ),
        { grow },
      )
      expect(Math.max(...l.heads.map(h => h.x + h.w))).toBeLessThanOrEqual(PAPER.w - MARGIN)
    }
})

test("名前の箱は 1 行 10 字で折り返し、改行も行にする。3 行を超えた分は … で切り、切れた事を残す", () => {
  const head = (caption: string) => lay({ lifelines: [{ id: "a", caption }], steps: [] }).heads[0]!
  const rows = (caption: string) => head(caption).lines.map(l => l.runs.map(r => r.text).join(""))
  expect(rows("字".repeat(25)).map(r => r.length)).toEqual([10, 10, 5])
  expect(rows("一\n二\n三")).toEqual(["一", "二", "三"])
  expect(head("一\n二\n三").truncated).toBe(false)
  expect(rows("一\n二\n三\n四")).toEqual(["一", "二", "三…"])
  // 箱の幅は、切ったあとの字で決める
  expect(head(`一\n二\n三\n${"字".repeat(10)}`).w).toBe(head("一\n二\n三").w)
  expect(head(`一\n二\n${"字".repeat(6)}\n四`).w).toBeGreaterThan(head(`一\n二\n${"字".repeat(6)}`).w)
  expect(head("字".repeat(31))).toMatchObject({
    truncated: true,
    h: head("字".repeat(30)).h,
    w: head("字".repeat(30)).w,
  })
})

test("絵の形は、絵の下に名前を置いて自分の高さのまま。箱どうしは高さがそろい、下の端はどれも同じで、縦の線はそこから始まる", () => {
  const data = of(["a", "b", "c"], [call("1", "a", "b")])
  const [a, b, c] = data.lifelines as [Sequence["lifelines"][0], Sequence["lifelines"][0], Sequence["lifelines"][0]]
  const l = lay({
    ...data,
    lifelines: [{ ...a, picture: { shape: "x" } }, b, { ...c, caption: "とても長い名前なので折り返す箱" }],
  })
  const [pic, box, tall] = l.heads
  expect(new Set(l.heads.map(h => h.y + h.h)).size).toBe(1)
  expect(box?.h).toBe(tall?.h)
  expect(pic?.y).toBe(MARGIN)
  expect(pic?.picture?.rect).toMatchObject({ y: MARGIN, w: 60, h: 56 })
  expect(pic?.text.y).toBe(MARGIN + 56)
  expect(box?.picture).toBeUndefined()
  expect(l.rows[0]!.top).toBeGreaterThan(pic!.y + pic!.h)
})
