// AI に見せる、文字が全部は出ない物（形の定義の truncatedOf）と、アクションの定義の truncatedFix から集めた直すアクション（大きさを変える・リストの行の高さを合わせる）。直すアクションを行えば切れが無くなる
import { expect, test } from "bun:test"
import type { ActionId } from "../../../../web/src/core/catalog"
import type { ShapeItemDef } from "../../../../web/src/core/def/item"
import {
  type AiTruncated,
  itemAiTruncated,
  NOT_TRUNCATED,
  TRUNCATED_FIX_CHECK,
} from "../../../../web/src/plugins/base/ai-look"
import { shapePieces } from "../../../../web/src/plugins/base/search/items"
import { withRowLines } from "../../../../web/src/plugins/items/list/rows"
import { drawingPage } from "../../../lineup"
import { CORE_CATALOG } from "../../../support"

const LONG = "とても長い文字がここに続いていて、この狭い形の中には決して収まりきらない"

// 定義 id の形を、項目 props（既定で埋める）と大きさ size で置いた物
function placed(id: string, props: object, size: { w: number; h: number }, rest: object = {}) {
  const def = CORE_CATALOG.items.get(id) as ShapeItemDef
  return { def, item: { id: "s", item: id, x: 0, y: 0, ...size, props: def.props.parse(props), ...rest }, size }
}

// 直すアクションを順に行った形（アクションと同じ変え方で: 大きさを変えるのは w・h、行の高さは list の withRowLines）
function fixed(item: { id: string; w: number; h: number }, cut: AiTruncated) {
  let now = item
  for (const fix of cut.fixes ?? []) {
    const args = fix.args as { w?: number; h?: number; rows?: string[]; lines?: "fit" }
    if (fix.action === "@matomezu/paper:item-resize") now = { ...now, w: args.w ?? now.w, h: args.h ?? now.h }
    else if (fix.action === "@matomezu/list:row-lines-set")
      now = withRowLines(now as never, args.lines as "fit", args.rows) as never
    else throw new Error(`知らない直すアクション ${fix.action}`)
  }
  return { item: now, size: { w: now.w, h: now.h } }
}

// 形 item だけを置いた図面の、文字が全部は出ない物
const truncatedOn = (item: object, catalog = CORE_CATALOG) =>
  itemAiTruncated(catalog, drawingPage("p1", { items: [item] } as never))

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
    need: [["h"]],
  },
  {
    name: "箱の 1 行のブロックが … で切れる（要る幅）",
    ...placed("@matomezu/box:shape-box", {}, { w: 120, h: 200 }, { blocks: blocks([LONG, "single"]) }),
    parts: ["b0"],
    need: [["w"]],
  },
  {
    name: "形のキャプションが切れる（要る幅）",
    ...placed("@matomezu/shape:shape-hexagon", { caption: LONG }, { w: 120, h: 48 }),
    parts: ["caption"],
    need: [["w"]],
  },
  {
    name: "横向きの台形のキャプションが切れる（縦に並ぶので要る高さ）",
    ...placed("@matomezu/shape:shape-trapezoid", { caption: LONG, turned: true }, { w: 48, h: 120 }),
    parts: ["caption"],
    need: [["h"]],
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
    need: [["w"], ["r1"]],
  },
  {
    name: "チャートのキャプションと本文（要る幅と高さ）",
    ...placed("@matomezu/data:shape-data", { caption: LONG, body: `${LONG}${LONG}${LONG}` }, { w: 160, h: 90 }),
    parts: ["caption", "body"],
    need: [["w", "h"]],
  },
]

for (const c of CASES) {
  test(c.name, () => {
    const [cut] = truncatedOn(c.item) as [AiTruncated]
    // AI に渡すのは id・切れた所・直すアクションだけ（形の答えた要る大きさは、アクションの引数になる）
    expect(Object.keys(cut)).toEqual(["id", "parts", "fixes"])
    expect(cut.parts).toEqual(c.parts)
    // 切れた所の名前は、検索の piece の名前（read_page の truncated と search の hits で同じ名前）
    const pieces = shapePieces(CORE_CATALOG, c.item as never).map(p => p.piece)
    expect(cut.parts.filter(p => !pieces.includes(p))).toEqual([])
    // 直すアクションごとの、変える大きさ（item-resize の w・h）か、高さを合わせる行（row-lines-set の rows）
    const need = (cut.fixes ?? []).map(f => {
      const args = f.args as { item?: string; list?: string; rows?: string[] }
      expect(args.item ?? args.list).toBe(c.item.id)
      return args.rows ?? Object.keys(args).filter(k => k !== "item")
    })
    expect(need).toEqual(c.need)
    // 直すアクションは台帳に在り、引数はそのアクションの args に合う（AI がそのまま perform に渡せる）
    for (const fix of cut.fixes ?? [])
      expect(CORE_CATALOG.actions.get(fix.action)?.args.safeParse(fix.args).success, fix.action).toBe(true)
    const after = fixed(c.item as never, cut)
    expect(c.def.truncatedOf?.(after.item as never, after.size)).toEqual(NOT_TRUNCATED)
  })
}

test("収まる形は切れを答えない", () => {
  const c = placed("@matomezu/shape:shape-hexagon", { caption: "短い" }, { w: 160, h: 48 })
  expect(c.def.truncatedOf?.(c.item as never, c.size)).toEqual(NOT_TRUNCATED)
})

const LIST_CASE = CASES.find(c => c.item.item === "@matomezu/list:shape-list")!

test("直すアクションは、形の大きさを変える物が先で、ページのタイプが外した物は添えない", () => {
  expect(truncatedOn(LIST_CASE.item)[0]?.fixes?.map(f => f.action)).toEqual([
    "@matomezu/paper:item-resize",
    "@matomezu/list:row-lines-set",
  ])
  const page = drawingPage()
  const type = CORE_CATALOG.pageTypes.get(page.type)!
  const without = (...ids: ActionId[]) =>
    ({
      ...CORE_CATALOG,
      pageTypes: new Map([
        ...CORE_CATALOG.pageTypes,
        [page.type, { ...type, actions: { ...type.actions, without: ids } }],
      ]),
    }) as typeof CORE_CATALOG
  const left = truncatedOn(LIST_CASE.item, without("@matomezu/paper:item-resize"))
  expect(left[0]?.fixes?.map(f => f.action)).toEqual(["@matomezu/list:row-lines-set"])
  // 直すアクションが 1 つも無ければ、切れた所だけ
  const none = truncatedOn(LIST_CASE.item, without("@matomezu/paper:item-resize", "@matomezu/list:row-lines-set"))
  expect(none).toEqual([{ id: "s", parts: LIST_CASE.parts }])
})

test("利用者だけが行うアクションは、直すアクションに添えない", () => {
  const id = "@matomezu/list:row-lines-set"
  const lines = { ...CORE_CATALOG.actions.get(id), userOnly: true }
  const catalog = {
    ...CORE_CATALOG,
    actions: new Map<string, unknown>([...CORE_CATALOG.actions, [id, lines]]),
  } as never
  expect(truncatedOn(LIST_CASE.item, catalog)[0]?.fixes?.map(f => f.action)).toEqual(["@matomezu/paper:item-resize"])
})

test("大きさを変えられない形には、item-resize を添えない", () => {
  const c = placed("@matomezu/shape:shape-hexagon", { caption: LONG }, { w: 120, h: 48 })
  const fixed = { ...c.def, capabilities: c.def.capabilities.filter(x => x !== "resizable") }
  const catalog = { ...CORE_CATALOG, items: new Map([...CORE_CATALOG.items, [c.def.id, fixed]]) } as typeof CORE_CATALOG
  const fix = catalog.actions.get("@matomezu/paper:item-resize")?.truncatedFix
  expect(fix?.(catalog, c.item as never, { parts: ["caption"], w: 500 })).toBe("none")
  expect(fix?.(CORE_CATALOG, c.item as never, { parts: ["caption"], w: 500 })).toEqual({ item: "s", w: 500 })
})

test("ページが対象でないアクションに書いた truncatedFix は、そのアクションの持ち主の warning（W039）", () => {
  expect(TRUNCATED_FIX_CHECK(CORE_CATALOG)).toEqual([])
  const resize = CORE_CATALOG.actions.get("@matomezu/paper:item-resize")!
  const id = "@test/fix:book-fix"
  const actions = new Map<string, unknown>([...CORE_CATALOG.actions, [id, { ...resize, id, target: "book" }]])
  expect(TRUNCATED_FIX_CHECK({ ...CORE_CATALOG, actions } as never)).toMatchObject([
    { code: "W039", plugin: "@test/fix", params: { id } },
  ])
})
