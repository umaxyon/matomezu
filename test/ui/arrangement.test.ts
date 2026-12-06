import { expect, test } from "bun:test"
import { BUILTIN } from "../../web/src/plugins"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import {
  type ArrangeableEntry,
  type ArrangeSection,
  alwaysShownIds,
  arrangedOrder,
  arrangementOf,
  sectionsOwnedBy,
  withDefault,
  withHidden,
  withMappingChanges,
  withMoved,
  withOpeners,
} from "../../web/src/ui/arrangement"
import { type AnyWidgetDef, type LayoutDef, menuCommands } from "../../web/src/ui/layout"
import { assembleUi } from "../../web/src/ui/plugin"

test("利用者の並びのとおりに並べ、並びに無い物は今の並びですぐ前にある物の後ろに入れる（前が無ければ先頭）。並びにだけある物は使わない", () => {
  expect(arrangedOrder(["c", "a", "b"], ["a", "b", "c"])).toEqual(["c", "a", "b"])
  // 並びに無い x は、今の並びですぐ前にある a の後ろ
  expect(arrangedOrder(["c", "a", "b"], ["a", "x", "b", "c"])).toEqual(["c", "a", "x", "b"])
  expect(arrangedOrder(["b", "a"], ["y", "a", "b"])).toEqual(["y", "b", "a"])
  expect(arrangedOrder(["gone", "b", "b", "a"], ["a", "b"])).toEqual(["b", "a"])
  expect(arrangedOrder([], ["a", "b"])).toEqual(["a", "b"])
})

test("並びに無い追加プラグインの物は、置いてほしいと書いた所に入れる（書いた物の前・後ろ。書いた物が無ければ並びの隣。どちらも無ければ末尾）", () => {
  const places = new Map([
    ["x", {}],
    ["y", { before: "a" }],
    ["z", { after: "gone" }],
  ])
  expect(arrangedOrder(["c", "a", "b"], ["a", "b", "c", "x"], places)).toEqual(["c", "a", "b", "x"])
  expect(arrangedOrder(["c", "a", "b"], ["y", "a", "b", "c"], places)).toEqual(["c", "y", "a", "b"])
  expect(arrangedOrder(["c", "a", "b"], ["a", "z", "b", "c"], places)).toEqual(["c", "a", "z", "b"])
})

const layout = {
  id: "t",
  slots: { s: ["a", "b", "c"], fixed: ["a", "b"] },
  menus: { m: ["k1", { either: ["k2", "k3"] }, "k4"] },
  contextMenus: { cm: ["k1", "-", "k2", "-", "k4"] },
} as unknown as LayoutDef
const arrangeable = new Map<string, ArrangeableEntry>([
  ["s", { kind: "slot", title: "S" as never, plugin: "p", arrange: "both" }],
  ["m", { kind: "menu", title: "M" as never, plugin: "p", arrange: "both" }],
  ["cm", { kind: "contextMenu", title: "CM" as never, plugin: "p", arrange: "hide" }],
  ["only", { kind: "slot", title: "O" as never, plugin: "p", arrange: "order" }],
])

test("並べ替え・隠せるスロットとメニューは並べ替えて隠し、右クリックのメニューは隠すだけ。いつも出す物は隠さない。ほかのスロットへの差分と許していない事の差分は使わない", () => {
  const changed = withMappingChanges(
    { ...layout, slots: { ...layout.slots, only: ["a", "b"] } } as unknown as LayoutDef,
    {
      s: { order: ["c", "b", "a"], hidden: ["b", "a"] },
      fixed: { hidden: ["a"] },
      m: { order: ["k4", "k2", "k1"], hidden: ["k2"] },
      cm: { order: ["k4"], hidden: ["k2"] },
      only: { order: ["b", "a"], hidden: ["b"] },
    },
    arrangeable,
    new Set(["a"]),
  )
  expect(changed.slots).toEqual({ s: ["c", "a"], fixed: ["a", "b"], only: ["b", "a"] } as never)
  expect(changed.menus).toEqual({ m: ["k4", "k1"] } as never)
  expect(changed.contextMenus).toEqual({ cm: ["k1", "-", "k4"] } as never)
  // either の組は、どれかのコマンドがいつも出す物なら隠さない
  const either = withMappingChanges(layout, { m: { hidden: ["k2"] } }, arrangeable, new Set(["k3"]))
  expect(either.menus).toEqual({ m: ["k1", { either: ["k2", "k3"] }, "k4"] } as never)
  expect(withMappingChanges(layout, {}, arrangeable, new Set())).toBe(layout)
})

test("いつも出す物を開く物（置いたスロットを開く・並べたメニューを開く）と、それを開く物も隠させない", () => {
  const widgets = new Map<string, AnyWidgetDef>([
    ["a", { id: "a", slots: ["s"], opens: ["inner"] } as unknown as AnyWidgetDef],
    ["inner-w", { id: "inner-w", slots: ["inner"], menus: ["m"] } as unknown as AnyWidgetDef],
    ["b", { id: "b", slots: ["s"] } as unknown as AnyWidgetDef],
  ])
  const l = { ...layout, slots: { ...layout.slots, inner: ["inner-w"] } } as unknown as LayoutDef
  expect([...withOpeners(l, widgets, new Set(["k4"]))].sort()).toEqual(["a", "inner-w", "k4"])
})

test("ビルトインの UI マッピングで、隠せる物を全部隠しても、設定へ行く道（ブック名 → ステージメニューのボタン → 画面の切り替え）と広げるボタンは残る", () => {
  const ui = assembleUi(BUILTIN_UI)
  const all = (ids: readonly unknown[]): string[] =>
    ids.flatMap(i => (typeof i === "string" ? [i] : [...menuCommands(i as never)]))
  const changes = Object.fromEntries(
    [...ui.arrangeable.keys()].map(id => {
      const items = { ...DEFAULT_LAYOUT.slots, ...DEFAULT_LAYOUT.menus, ...DEFAULT_LAYOUT.contextMenus } as Record<
        string,
        readonly unknown[]
      >
      return [id, { hidden: all(items[id] ?? []) }]
    }),
  )
  const shown = withOpeners(DEFAULT_LAYOUT, ui.widgets, alwaysShownIds(BUILTIN, ui))
  const hidden = withMappingChanges(DEFAULT_LAYOUT, changes, ui.arrangeable, shown)
  const slots = hidden.slots as Record<string, readonly string[]>
  expect(slots["@matomezu/base:stage-bottom"]).toEqual([
    "@matomezu/base:book-name",
    "@matomezu/base:footer-widen-button",
  ])
  expect(slots["@matomezu/base:footer-menu-basics"]).toEqual(["@matomezu/base:stage-menu-buttons"])
  expect(hidden.menus["@matomezu/base:stage-menu"]).toEqual(["@matomezu/base:screen-toggle"] as never)
  // コーナーステータスは並べ替えだけなので、隠す差分は使わない
  expect(slots["@matomezu/base:corner-statuses"]).toEqual(
    DEFAULT_LAYOUT.slots["@matomezu/base:corner-statuses"] as never,
  )
})

test("パーツポジションの画面の行は、差分の並びで並べ、隠した物も出す。1 つ動かす・隠す・既定に戻すとき、今のインスタンスに無い id は残す", () => {
  const changes = { s: { order: ["gone", "c", "a"], hidden: ["b", "gone2"] } }
  const sections = arrangementOf(layout, changes, arrangeable, new Map(), new Set(["a"]))
  const s = sections.find(x => x.id === "s")
  expect(s?.rows).toEqual([
    { id: "c", hidden: false, guarded: false },
    { id: "a", hidden: false, guarded: true },
    { id: "b", hidden: true, guarded: false },
  ])
  expect(sections.find(x => x.id === "cm")?.rows.map(r => r.id)).toEqual(["k1", "k2", "k4"])
  expect(sections.find(x => x.id === "m")?.rows.map(r => r.id)).toEqual(["k1", "k2", "k4"])
  const section = s as ArrangeSection
  expect(withMoved(changes, section, "b", -1).s).toEqual({ order: ["c", "b", "a", "gone"], hidden: ["b", "gone2"] })
  expect(withMoved(changes, section, "c", -1)).toBe(changes)
  expect(withHidden(changes, "s", "b", false).s).toEqual({ order: ["gone", "c", "a"], hidden: ["gone2"] })
  expect(withHidden(changes, "s", "c", true).s?.hidden).toEqual(["b", "gone2", "c"])
  expect(withDefault(changes, "s")).toEqual({})
})

test("パーツポジションで見る: そのプラグインの行がある区画だけを、区画の中の全部の行ごと残す", () => {
  const entry = (title: string): ArrangeableEntry =>
    ({ kind: "slot", arrange: "both", title, plugin: "@matomezu/base" }) as ArrangeableEntry
  const section = (id: string, rows: string[]): ArrangeSection => ({
    id,
    entry: entry(id),
    rows: rows.map(row => ({ id: row, hidden: false, guarded: false })),
  })
  const sections = [
    section("top", ["@matomezu/base:a", "@ex/mint:b"]),
    section("bottom", ["@matomezu/base:c"]),
    section("corner", ["@ex/mint:d"]),
  ]
  expect(sectionsOwnedBy(sections, "@ex/mint")).toEqual([sections[0], sections[2]] as ArrangeSection[])
  expect(sectionsOwnedBy(sections, "@ex/other")).toEqual([])
})

test("leadMenu の行（右プレスメニュー）は、パーツポジションの右クリックのメニューの区画に出ない（利用者は隠せない）", () => {
  const ui = assembleUi(BUILTIN_UI)
  const sections = arrangementOf(DEFAULT_LAYOUT, {}, ui.arrangeable, ui.widgets, new Set())
  const menuRows = sections.filter(s => s.entry.kind === "contextMenu").flatMap(s => s.rows.map(r => r.id))
  expect(menuRows.length).toBeGreaterThan(0)
  for (const lead of DEFAULT_LAYOUT.leadMenu ?? []) expect(menuRows).not.toContain(lead)
})

test("右プレスボタンの並び（pickerMenu）は、ビルトインが名乗る id への差分で並べ替えて隠す。パーツポジションの区画にも出る", () => {
  const ui = assembleUi(BUILTIN_UI)
  const id = "@matomezu/base:picker-menu"
  expect(ui.arrangeable.get(id)?.kind).toBe("pickerMenu")
  const [mailbox, library, projects] = DEFAULT_LAYOUT.pickerMenu ?? []
  const changes = { [id]: { order: [projects, mailbox, library] as string[], hidden: [library] as string[] } }
  const arranged = withMappingChanges(DEFAULT_LAYOUT, changes, ui.arrangeable, new Set())
  expect(arranged.pickerMenu).toEqual([projects, mailbox] as never)
  const section = arrangementOf(DEFAULT_LAYOUT, changes, ui.arrangeable, ui.widgets, new Set()).find(s => s.id === id)
  expect(section?.rows).toEqual([
    { id: projects, hidden: false, guarded: false },
    { id: mailbox, hidden: false, guarded: false },
    { id: library, hidden: true, guarded: false },
  ] as never)
})
