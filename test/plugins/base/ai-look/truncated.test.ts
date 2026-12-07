// AI に見せる、文字が全部は出ない物（形の定義の truncatedOf）: 切れた所を答え、添えた要る大きさ（外の幅・高さ、リストの行の行数）にすれば切れが無くなる
import { expect, test } from "bun:test"
import type { ShapeItemDef } from "../../../../web/src/core/def/item"
import { NOT_TRUNCATED, type Truncated } from "../../../../web/src/plugins/base/ai-look"
import { shapePieces } from "../../../../web/src/plugins/base/search/items"
import { CORE_CATALOG } from "../../../support"

const LONG = "とても長い文字がここに続いていて、この狭い形の中には決して収まりきらない"

// 定義 id の形を、項目 props（既定で埋める）と大きさ size で置いた物
function placed(id: string, props: object, size: { w: number; h: number }, rest: object = {}) {
  const def = CORE_CATALOG.items.get(id) as ShapeItemDef
  return { def, item: { id: "s", item: id, x: 0, y: 0, ...size, props: def.props.parse(props), ...rest }, size }
}

// 要る大きさにした形（リストの行は、要る行数を行に持たせる）
function fixed(item: { w: number; h: number; children?: { id: string; props: object }[] }, cut: Truncated) {
  const size = { w: cut.w ?? item.w, h: cut.h ?? item.h }
  const lines = cut.lines ?? {}
  const children = item.children?.map(r => {
    const n = lines[`${r.id}/body`]
    return n === undefined ? r : { ...r, props: { ...r.props, lines: n } }
  })
  return { item: { ...item, ...size, ...(children ? { children } : {}) }, size }
}

const row = (id: string, caption: string, body: string) => ({
  id,
  item: "list.row",
  props: { caption, captionAlign: "left", body, bodyAlign: "left", rule: false },
})

const blocks = (...texts: (string | [string, "single"])[]) =>
  texts.map((t, i) =>
    typeof t === "string"
      ? { id: `b${i}`, text: t, align: "left" }
      : { id: `b${i}`, text: t[0], align: "left", lines: t[1] },
  )

const CASES = [
  {
    name: "箱の本文が高さに収まらない（今の幅で要る高さ）",
    ...placed("@matomezu/box:shape-box", {}, { w: 120, h: 40 }, { blocks: blocks(LONG, LONG) }),
    parts: ["b0", "b1"],
    need: ["h"],
  },
  {
    name: "箱の 1 行のブロックが … で切れる（要る幅）",
    ...placed("@matomezu/box:shape-box", {}, { w: 120, h: 200 }, { blocks: blocks([LONG, "single"]) }),
    parts: ["b0"],
    need: ["w"],
  },
  {
    name: "形のキャプションが切れる（要る幅）",
    ...placed("@matomezu/shape:shape-hexagon", { caption: LONG }, { w: 120, h: 48 }),
    parts: ["caption"],
    need: ["w"],
  },
  {
    name: "横向きの台形のキャプションが切れる（縦に並ぶので要る高さ）",
    ...placed("@matomezu/shape:shape-trapezoid", { caption: LONG, turned: true }, { w: 48, h: 120 }),
    parts: ["caption"],
    need: ["h"],
  },
  {
    name: "リストのキャプションと行のキャプション（要る幅）と、行の本文（要る行数）",
    ...placed(
      "@matomezu/list:shape-list",
      { caption: LONG },
      { w: 160, h: 300 },
      { children: [row("r1", LONG, `${LONG}${LONG}${LONG}`), row("r2", "短い", "短い")] },
    ),
    parts: ["caption", "r1/caption", "r1/body"],
    need: ["w", "lines"],
  },
  {
    name: "データのキャプションと本文（要る幅と高さ）",
    ...placed("@matomezu/data:shape-data", { caption: LONG, body: `${LONG}${LONG}${LONG}` }, { w: 160, h: 90 }),
    parts: ["caption", "body"],
    need: ["w", "h"],
  },
]

for (const c of CASES) {
  test(c.name, () => {
    const cut = c.def.truncatedOf?.(c.item as never, c.size) as Truncated
    expect(cut.parts).toEqual(c.parts)
    // 切れた所の名前は、検索の piece の名前（read_page の truncated と search の hits で同じ名前）
    const pieces = shapePieces(CORE_CATALOG, c.item as never).map(p => p.piece)
    expect(cut.parts.filter(p => !pieces.includes(p))).toEqual([])
    expect(Object.keys(cut).filter(k => k !== "parts")).toEqual(c.need)
    const after = fixed(c.item as never, cut)
    expect(c.def.truncatedOf?.(after.item as never, after.size)).toEqual(NOT_TRUNCATED)
  })
}

test("収まる形は切れを答えない", () => {
  const c = placed("@matomezu/shape:shape-hexagon", { caption: "短い" }, { w: 160, h: 48 })
  expect(c.def.truncatedOf?.(c.item as never, c.size)).toEqual(NOT_TRUNCATED)
})
