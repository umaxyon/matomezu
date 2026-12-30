import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render, screen, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { z } from "zod"
import { problemText } from "../../web/src/core/errors"
import { type Warning, warning, warningText } from "../../web/src/core/warnings"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { defineWorkspace, STAGE_BASE_SLOTS } from "../../web/src/plugins/base/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import { defineCommand } from "../../web/src/store/commands/def"
import { createMatomezu } from "../../web/src/store/create"
import { definePlugin, type Plugin } from "../../web/src/store/plugin"
import {
  checkLayout,
  defineLayout,
  defineWidget,
  type LayoutDef,
  onlyOpened,
  placeAdded,
  placeAddedWithWarnings,
  shownLayout,
  skipAbsent,
  tidySeparators,
  withPageMenus,
} from "../../web/src/ui/layout"
import { assembleUi, definePluginUi } from "../../web/src/ui/plugin"
import { MatomezuProvider, useLayoutWarnings } from "../../web/src/ui/store-context"
import { WindowRoot } from "../../web/src/ui/WindowRoot"
import { SAMPLE_BOOKS } from "../sample-books"
import { showFirstBook, shown } from "../support"

afterEach(cleanup)

const instance = () =>
  shown(
    createMatomezu({
      plugins: BUILTIN_UI,
      controlCenter: BUILTIN_CONTROL_CENTER,
      books: SAMPLE_BOOKS,
      lang: "ja",
    }),
  )
const ui = assembleUi(BUILTIN_UI)
const commands = new Set(instance().catalog.store.commands.keys())
const screens = {
  screens: new Set(instance().catalog.core.screens.keys()),
  screenArrangements: new Set(instance().catalog.core.screenArrangements.keys()),
}

// タブを上の行に移した UI マッピング
const TABS_ON_TOP = defineLayout({
  ...DEFAULT_LAYOUT,
  id: "tabs-on-top",
  slots: {
    ...DEFAULT_LAYOUT.slots,
    "@matomezu/base:stage-top": ["@matomezu/base:toolbox", "@matomezu/base:page-tabs"],
    "@matomezu/base:stage-bottom": ["@matomezu/base:book-name"],
    "@matomezu/base:footer-menu-book-tools": [],
  },
})

describe("UI マッピング", () => {
  test("既定の UI マッピングには食い違いが無い", () => {
    expect(checkLayout(DEFAULT_LAYOUT, ui, commands, screens)).toEqual([])
  })

  test("知らないウィジェット・置けないスロット・インスタンスに無いコマンドは error", () => {
    const bad = {
      id: "bad",
      slots: {
        root: ["@matomezu/base:window"],
        "@matomezu/base:one-screen": ["@matomezu/base:screens-view"],
        "@matomezu/base:book-screen": ["@matomezu/base:workspace"],
        "@matomezu/base:stage-top": ["nope", "@matomezu/base:book-view"],
        "@matomezu/base:stage-bottom": ["@matomezu/base:book-name"],
      },
      menus: { "@matomezu/base:stage-menu": [{ either: ["@matomezu/base:stage-split", "stage.nope"] }] },
    } as unknown as LayoutDef
    expect(checkLayout(bad, ui, commands, screens).map(problemText)).toEqual([
      "E207 layout bad: slot @matomezu/base:stage-top has unknown widget nope",
      "E208 layout bad: widget @matomezu/base:book-view cannot be placed in slot @matomezu/base:stage-top",
      "E209 layout bad: menu @matomezu/base:stage-menu has unknown command stage.nope",
      "E212 layout bad: menu @matomezu/base:stage-menu is not shown by any placed widget",
    ])
  })

  test("中身を書いたのに、置いたウィジェットのどれも開けないスロットとメニューは error", () => {
    // 根にステージの骨組みが無いので、ステージのスロットもメニューも画面に出ない
    const noStages = defineLayout({
      ...DEFAULT_LAYOUT,
      id: "no-stages",
      slots: { ...DEFAULT_LAYOUT.slots, root: ["@matomezu/base:dialog-host"] },
    })
    expect(checkLayout(noStages, ui, commands, screens).map(problemText)).toEqual([
      "E211 layout no-stages: slot @matomezu/base:book-screen is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:library-screen is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/control-center:screen is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/taskboard:ticket-screen is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/control-center:side-column is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/control-center:content-areas is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/control-center:footer-frames is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/control-center:projects is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/control-center:workroom-columns is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/control-center:workroom-row-line is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/taskboard:workflow-view is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/workflow:workflow-tools is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/taskboard:story-map-footer is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/control-center:picked-detail is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:one-screen is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:split-rows is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:stage-bottom-left is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:stage-side is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:stage-body is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:book-layers is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:screen-layers is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:sheet-layers is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:stage-bottom is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:book-name-head is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:book-name-tail is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:stage-corner is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:footer-menu-map is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:footer-menu-split is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:footer-menu-history is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:footer-menu-basics is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:footer-menu-book-tools is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:footer-menu-end is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:right-side-panel is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:system-folder-view is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:mail-actions is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:mail-mark is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:bookmarks is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:wide-search-modes is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:trash-tools is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:rich-bar is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:text-assists is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:text-suggesters is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:record-openers is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:question-openers is not opened by any placed widget",
      "E211 layout no-stages: slot @matomezu/base:corner-statuses is not opened by any placed widget",
      "E212 layout no-stages: menu @matomezu/base:stage-menu is not shown by any placed widget",
      "E213 layout no-stages: context menu @matomezu/base:library-entry-context is not opened by any placed widget or book view",
      "E213 layout no-stages: context menu @matomezu/base:library-reference-context is not opened by any placed widget or book view",
      "E213 layout no-stages: context menu @matomezu/base:library-folder-context is not opened by any placed widget or book view",
      "E213 layout no-stages: context menu @matomezu/base:add-page-menu is not opened by any placed widget or book view",
      "E213 layout no-stages: context menu @matomezu/base:page-context is not opened by any placed widget or book view",
      "E213 layout no-stages: context menu @matomezu/base:binder-context is not opened by any placed widget or book view",
      "E213 layout no-stages: context menu @matomezu/base:reference-context is not opened by any placed widget or book view",
      "E213 layout no-stages: context menu @matomezu/base:page-list-context is not opened by any placed widget or book view",
      "E213 layout no-stages: context menu @matomezu/slide:slide-context is not opened by any placed widget or book view",
      "E213 layout no-stages: context menu @matomezu/slide:item-context is not opened by any placed widget or book view",
      "E213 layout no-stages: context menu @matomezu/taskboard:ticket-context is not opened by any placed widget or book view",
    ])
    // 中身を書かなければ、ステージの無い画面にできる
    const bare = defineLayout({ id: "bare", slots: { root: ["@matomezu/base:dialog-host"] }, menus: {} })
    expect(checkLayout(bare, ui, commands, screens)).toEqual([])
  })

  test("onlyOpened は、置いたウィジェットが開くスロットとメニューだけを残す（根を替えた UI マッピングから、届かなくなった物を落とす）", () => {
    const plugins = instance().plugins
    const noStages = defineLayout({
      ...DEFAULT_LAYOUT,
      id: "no-stages",
      slots: { ...DEFAULT_LAYOUT.slots, root: ["@matomezu/base:dialog-host"] },
    })
    const kept = onlyOpened(noStages, plugins, ui)
    expect(checkLayout(kept, ui, commands, screens)).toEqual([])
    expect(kept.slots.root).toEqual(["@matomezu/base:dialog-host"])
    expect(kept.slots["@matomezu/base:stage-body"]).toBeUndefined()
    expect(kept.menus["@matomezu/base:stage-menu"]).toBeUndefined()
    // 開くスロットの先に置いた物は、画面の UI マッピングと同じに残す
    const draws = onlyOpened(
      defineLayout({
        ...DEFAULT_LAYOUT,
        id: "draws",
        slots: { ...DEFAULT_LAYOUT.slots, root: ["@matomezu/base:draw-page"] },
      }),
      plugins,
      ui,
    )
    expect(draws.slots["@matomezu/base:sheet-layers"]).toEqual(DEFAULT_LAYOUT.slots["@matomezu/base:sheet-layers"])
    expect(draws.slots["@matomezu/base:stage-body"]).toBeUndefined()
  })

  test("ステージの骨組みは defineWorkspace で差し替えられる（ステージごとに必ず開けるスロットを全部開ける）", () => {
    const MyWorkspace = () => <p>my workspace</p>
    const MY_WORKSPACE = defineWorkspace({ id: "w:workspace", view: MyWorkspace })
    expect(MY_WORKSPACE.opens).toEqual(STAGE_BASE_SLOTS)
    const mine = definePluginUi(definePlugin({ id: "w" }), { widgets: [MY_WORKSPACE] })
    const widgets = assembleUi([...BUILTIN_UI, mine]).widgets
    const layout = {
      ...DEFAULT_LAYOUT,
      id: "mine",
      slots: {
        ...DEFAULT_LAYOUT.slots,
        "@matomezu/base:book-screen": ["w:workspace"],
        root: [
          "@matomezu/base:window",
          "@matomezu/base:dialog-host",
          "@matomezu/base:bookmark-host",
          "@matomezu/base:tool-picker",
        ],
      },
    }
    // 右サイドパネルを開けない骨組みなら、その中身を書いた UI マッピングは error
    expect(checkLayout(layout as unknown as LayoutDef, { ...ui, widgets }, commands, screens).map(p => p.code)).toEqual(
      ["E211"],
    )
    const { "@matomezu/base:right-side-panel": _, ...slots } = layout.slots
    expect(checkLayout({ ...layout, slots } as unknown as LayoutDef, { ...ui, widgets }, commands, screens)).toEqual([])
  })

  test("右クリックのメニューのインスタンスに無いコマンドと、どのコンポーネントも開かないメニューは error", () => {
    const bad = {
      ...DEFAULT_LAYOUT,
      id: "bad",
      contextMenus: {
        "@matomezu/paper:paper-context": ["drawing.nope"],
        "other.context": ["@matomezu/base:stage-split"],
      },
    } as unknown as LayoutDef
    expect(checkLayout(bad, ui, commands, screens).map(problemText)).toEqual([
      "E209 layout bad: menu @matomezu/paper:paper-context has unknown command drawing.nope",
      "E213 layout bad: context menu other.context is not opened by any placed widget or book view",
    ])
  })

  test("ダイアログのビューが開くと名乗った右クリックのメニュー（dialogContextMenus）は、開くメニューと数える", () => {
    // ダイアログだけが開く右クリックのメニューを、既定のレイアウトに足して試す（行はほかのメニューの物を借りる）
    const [first] = Object.values(DEFAULT_LAYOUT.contextMenus as Record<string, readonly string[]>).filter(
      ids => ids.length > 0,
    )
    const layout = { ...DEFAULT_LAYOUT, contextMenus: { ...DEFAULT_LAYOUT.contextMenus, "x:dialog-context": first } }
    const named = { ...ui, dialogContextMenus: new Map([["x:dialog", ["x:dialog-context"]]]) }
    expect(checkLayout(layout as never, named, commands, screens).map(problemText)).toEqual([])
    const kept = onlyOpened(layout as never, BUILTIN, named as never)
    expect((kept.contextMenus as Record<string, unknown>)["x:dialog-context"]).toEqual(first)
    const without = { ...ui, dialogContextMenus: new Map() }
    expect(checkLayout(layout as never, without, commands, screens).map(problemText)).toEqual([
      "E213 layout default: context menu x:dialog-context is not opened by any placed widget or book view",
    ])
  })

  test("ダイアログのビューが描くと名乗ったスロット（dialogSlots）は、画面に置いたウィジェットが開かなくても開くスロットと数える", () => {
    expect(ui.dialogSlots.get("@matomezu/taskboard:project-settings")).toEqual([
      "@matomezu/taskboard:project-settings-general",
    ])
    const without = { ...ui, dialogSlots: new Map() }
    expect(checkLayout(DEFAULT_LAYOUT, without, commands, screens).map(problemText)).toEqual([
      "E211 layout default: slot @matomezu/taskboard:project-settings-general is not opened by any placed widget",
      "E211 layout default: slot @matomezu/base:participant-welcome-extras is not opened by any placed widget",
      "E211 layout default: slot @matomezu/base:usage-tour-rows is not opened by any placed widget",
      // ダイアログのスロットに置いたウィジェットが開くスロットも、開かれない
      "E211 layout default: slot @matomezu/taskboard:first-project-steps is not opened by any placed widget",
      "E211 layout default: slot @matomezu/taskboard:new-project-steps is not opened by any placed widget",
      "E211 layout default: slot @matomezu/base:settings-categories is not opened by any placed widget",
    ])
  })

  test("anchorMenu のインスタンスに無いコマンドは error。置けるのは引数の無いコマンドとアンカーの id を引数に取れるコマンドだけ", () => {
    const bad = { ...DEFAULT_LAYOUT, id: "bad", anchorMenu: ["drawing.nope"] } as unknown as LayoutDef
    expect(checkLayout(bad, ui, commands, screens).map(problemText)).toEqual([
      "E209 layout bad: menu anchorMenu has unknown command drawing.nope",
    ])
    defineLayout({
      ...DEFAULT_LAYOUT,
      id: "typed",
      // @ts-expect-error tool-set は道具の id だけを取る
      anchorMenu: ["@matomezu/base:tell-ai", "@matomezu/base:stage-split", "@matomezu/base:tool-set"],
    })
  })

  test("leadMenu のインスタンスに無いコマンドは error。置けるのは引数の無いコマンドだけ", () => {
    const bad = { ...DEFAULT_LAYOUT, id: "bad", leadMenu: ["drawing.nope"] } as unknown as LayoutDef
    expect(checkLayout(bad, ui, commands, screens).map(problemText)).toEqual([
      "E209 layout bad: menu leadMenu has unknown command drawing.nope",
    ])
    // 右プレスボタンの並び（pickerMenu）も同じ
    const badButtons = { ...DEFAULT_LAYOUT, id: "bad", pickerMenu: ["drawing.nope"] } as unknown as LayoutDef
    expect(checkLayout(badButtons, ui, commands, screens).map(problemText)).toEqual([
      "E209 layout bad: menu pickerMenu has unknown command drawing.nope",
    ])
    defineLayout({
      ...DEFAULT_LAYOUT,
      id: "typed",
      // @ts-expect-error tool-set は道具の id を取る
      leadMenu: ["@matomezu/base:tool-picker", "@matomezu/base:tool-set"],
    })
  })

  test("右クリックのメニューに置けるのは、引数の無いコマンドと受け取る物を引数に取れるコマンドだけ", () => {
    defineLayout({
      ...DEFAULT_LAYOUT,
      id: "typed",
      // @ts-expect-error page-open はページの id を受け取るが、図面のメニューは何も渡さない
      contextMenus: { "@matomezu/paper:paper-context": ["@matomezu/base:book-settings", "@matomezu/base:page-open"] },
    })
  })

  test("食い違いのある UI マッピングは、画面に置くときに error", () => {
    const bad = { id: "bad", slots: { root: ["nope"] }, menus: {} } as unknown as LayoutDef
    let thrown: unknown
    try {
      render(
        <MatomezuProvider instance={instance()} layout={bad}>
          <WindowRoot />
        </MatomezuProvider>,
      )
    } catch (e) {
      thrown = e
    }
    expect(thrown).toMatchObject({ name: "MatomezuError", code: "E210" })
  })

  test("UI マッピングの型: 置けないスロット・知らないウィジェット・引数の要るコマンドは型の誤り（行わない）", () => {
    const typeOnly = () => {
      // @ts-expect-error ブックのビューの置き場は、ステージの本体にしか置けない
      defineLayout({ id: "x", slots: { "@matomezu/base:stage-top": ["@matomezu/base:book-view"] }, menus: {} })
      // @ts-expect-error 知らないウィジェット
      defineLayout({ id: "x", slots: { "@matomezu/base:stage-top": ["nope"] }, menus: {} })
      // @ts-expect-error page-open はページの id を取るので、メニューに置けない
      defineLayout({ id: "x", slots: {}, menus: { "@matomezu/base:stage-menu": ["@matomezu/base:page-open"] } })
    }
    expect(typeOnly).toBeFunction()
  })

  test("UI マッピングを替えると、その場で組み直す（タブを上の行へ）", () => {
    const a = instance()
    const { rerender } = render(
      <MatomezuProvider instance={a} layout={DEFAULT_LAYOUT}>
        <WindowRoot />
      </MatomezuProvider>,
    )
    const toolbar = () => screen.getByRole("toolbar", { name: "ツール", hidden: true }).parentElement!
    expect(within(toolbar()).queryByRole("tablist")).toBeNull()
    rerender(
      <MatomezuProvider instance={a} layout={TABS_ON_TOP}>
        <WindowRoot />
      </MatomezuProvider>,
    )
    expect(within(toolbar()).getByRole("tablist")).toBeTruthy()
  })
})

describe("ウィジェット", () => {
  const Ping = () => <p>ping</p>

  test("プラグインのウィジェットは、頭にプラグインの id と : を付ける", () => {
    const bad = definePluginUi(definePlugin({ id: "w" }), {
      widgets: [defineWidget({ id: "ping", slots: ["root"], view: Ping })],
    })
    expect(() => assembleUi([...BUILTIN_UI, bad])).toThrow("E301")
  })

  test("同じ id のウィジェットは error。差し替えは overrides の widgets で、置けるスロットは変わらない", () => {
    const twice = definePluginUi(definePlugin({ id: "w" }), {
      widgets: [defineWidget({ id: "w:ping", slots: ["root"], view: Ping })],
    })
    expect(() => assembleUi([...BUILTIN_UI, twice, twice])).toThrow("E001")
    const Tabs = () => <p>my tabs</p>
    const replace = definePluginUi(definePlugin({ id: "w" }), {
      overrides: { widgets: { "@matomezu/base:page-tabs": Tabs } },
    })
    const replaced = assembleUi([...BUILTIN_UI, replace]).widgets.get("@matomezu/base:page-tabs")
    const View = replaced?.view as () => ReactNode
    render(<View />)
    expect(screen.getByText("my tabs")).toBeTruthy()
    expect(replaced?.slots).toEqual(ui.widgets.get("@matomezu/base:page-tabs")?.slots)
  })
})

test("右クリックのメニューの区切り線は、先頭・末尾・続けてのものを消す", () => {
  expect(tidySeparators(["-", "a", "-", "-", "b", "-"])).toEqual(["a", "-", "b"])
  expect(tidySeparators(["-", "-"])).toEqual([])
})

test("ページのメニューは、共通の行の head、区切り線、そのメニューの行、区切り線、tail の順。行が無ければ区切り線を続けない。ほかのメニューは変えない", () => {
  const layout = {
    id: "t",
    slots: {},
    menus: {},
    contextMenus: { "p:own": ["o1", "-", "o2"], "p:thing": ["t1"], "p:button": ["b1"] },
    pageMenu: { head: ["h1", "-", "h2"], tail: ["s1"] },
  } as unknown as LayoutDef
  const paged = withPageMenus(layout, new Set(["p:own", "p:empty"]))
  expect(paged.contextMenus as unknown).toEqual({
    "p:own": ["h1", "-", "h2", "-", "o1", "-", "o2", "-", "s1"],
    "p:empty": ["h1", "-", "h2", "-", "s1"],
    "p:thing": ["t1"],
    "p:button": ["b1"],
  })
  // 既定の UI マッピングには共通の行が 1 つだけあり、ページのメニューを名乗るのは紙・スライド・ツリー・シーケンス図・構成図・画像・HTML・マークダウン・データセット
  expect([...assembleUi(BUILTIN_UI).pageMenus].sort()).toEqual([
    "@matomezu/data:dataset-context",
    "@matomezu/dir:dir-context",
    "@matomezu/html:page-context",
    "@matomezu/image:image-context",
    "@matomezu/markdown:pane-context",
    "@matomezu/paper:paper-context",
    "@matomezu/sequence:sequence-context",
    "@matomezu/slide:slide-context",
    "@matomezu/tree:tree-context",
  ])
})

describe("取り込んだプラグインの置き場所", () => {
  const Ping = () => <p>ping</p>
  const open = defineCommand({
    id: "p:open",
    title: "Open" as never,
    run: () => {},
    when: () => true,
    place: { menus: ["@matomezu/base:stage-menu"] },
  })
  const edit = defineCommand({
    id: "p:edit",
    title: "Edit" as never,
    run: () => {},
    when: () => true,
    place: { contextMenus: ["@matomezu/paper:item-context", "@matomezu/paper:paper-context"] },
  })
  const note = defineCommand({
    id: "p:note",
    title: "Note" as never,
    run: (_ctx, _a, _anchor: string) => {},
    when: () => true,
    place: { anchorMenu: true },
  })
  const lead = defineCommand({
    id: "p:lead",
    title: "Lead" as never,
    run: () => {},
    when: () => true,
    place: { leadMenu: true, pickerMenu: true },
  })
  const added = definePluginUi(definePlugin({ id: "p", commands: [open, edit, note, lead] }), {
    widgets: [
      defineWidget({
        id: "p:ping",
        title: "Ping" as never,
        slots: ["@matomezu/base:stage-top", "@matomezu/base:stage-bottom"],
        place: "@matomezu/base:stage-bottom",
        view: Ping,
      }),
    ],
  })

  test("置いてほしいと書いたウィジェットとコマンドを、既定の UI マッピングの末尾に足す。右クリックのメニューは区切り線で分け、もうあるものは足さない", () => {
    const layout = placeAdded(DEFAULT_LAYOUT, [...BUILTIN_UI, added])
    expect(layout.slots["@matomezu/base:stage-bottom"] as readonly unknown[] | undefined).toEqual([
      ...DEFAULT_LAYOUT.slots["@matomezu/base:stage-bottom"],
      "p:ping",
    ])
    expect(layout.slots["@matomezu/base:stage-top"] as readonly unknown[] | undefined).toEqual(
      DEFAULT_LAYOUT.slots["@matomezu/base:stage-top"],
    )
    expect(layout.menus["@matomezu/base:stage-menu"] as readonly unknown[] | undefined).toEqual([
      ...DEFAULT_LAYOUT.menus["@matomezu/base:stage-menu"],
      "p:open",
    ])
    expect(layout.contextMenus?.["@matomezu/paper:item-context"] as readonly unknown[] | undefined).toEqual([
      ...DEFAULT_LAYOUT.contextMenus["@matomezu/paper:item-context"],
      "-",
      "p:edit",
    ])
    expect(layout.contextMenus?.["@matomezu/paper:paper-context"] as readonly unknown[] | undefined).toEqual([
      ...DEFAULT_LAYOUT.contextMenus["@matomezu/paper:paper-context"],
      "-",
      "p:edit",
    ])
    // 押した物にアンカーがあるときのメニュー（anchorMenu）にも、末尾に足す
    expect(layout.anchorMenu as readonly unknown[] | undefined).toEqual(["p:note"])
    // どのメニューにも先頭に置くコマンド（leadMenu）は、その並びの末尾に足す
    expect(layout.leadMenu as readonly unknown[] | undefined).toEqual([...(DEFAULT_LAYOUT.leadMenu ?? []), "p:lead"])
    // 右プレスボタンの並び（pickerMenu）も、その並びの末尾に足す
    expect(layout.pickerMenu as readonly unknown[] | undefined).toEqual([
      ...(DEFAULT_LAYOUT.pickerMenu ?? []),
      "p:lead",
    ])
    expect(placeAdded(layout, [added])).toEqual(layout)
    const all = assembleUi([...BUILTIN_UI, added])
    const commandsWith = new Set([...commands, "p:open", "p:edit", "p:note", "p:lead"])
    expect(checkLayout(layout, all, commandsWith, screens)).toEqual([])
  })

  test("自分が定義したスクリーンを描くウィジェットは、place を書かなくても、そのスクリーンのスロットに置く。ほかのプラグインのスクリーンを描くウィジェットは置かない", () => {
    const own = definePluginUi(
      definePlugin({
        id: "q",
        screens: [{ id: "q:s", title: "S" as never, aiDescription: "", props: z.strictObject({}) }],
      }),
      {
        widgets: [
          defineWidget({ id: "q:own", slots: ["q:s" as never], view: Ping }),
          defineWidget({ id: "q:other", slots: ["@matomezu/base:book-screen"], view: Ping }),
        ],
      },
    )
    const layout = placeAdded(DEFAULT_LAYOUT, [...BUILTIN_UI, own]) as { slots: Record<string, readonly string[]> }
    expect(layout.slots["q:s"]).toEqual(["q:own"])
    expect(layout.slots["@matomezu/base:book-screen"]).toEqual(DEFAULT_LAYOUT.slots["@matomezu/base:book-screen"])
  })

  test("置いてほしいウィジェットのすぐ前（before）・すぐ後ろ（after）に足す。名指ししたウィジェットが並びに無い（W016）・両方書いた（W017）なら置かずに warning", () => {
    const Layer = () => null
    const layers = definePluginUi(definePlugin({ id: "q" }), {
      widgets: [
        defineWidget({
          id: "q:under",
          slots: ["@matomezu/base:book-layers"],
          place: { slot: "@matomezu/base:book-layers", before: "@matomezu/base:book-content" },
          view: Layer,
        }),
        defineWidget({
          id: "q:over",
          slots: ["@matomezu/base:book-layers"],
          place: { slot: "@matomezu/base:book-layers", after: "@matomezu/base:paper-layer" },
          view: Layer,
        }),
        defineWidget({
          id: "q:lost",
          slots: ["@matomezu/base:book-layers"],
          place: { slot: "@matomezu/base:book-layers", before: "q:nothing" },
          view: Layer,
        }),
        defineWidget({
          id: "q:both",
          slots: ["@matomezu/base:book-layers"],
          place: {
            slot: "@matomezu/base:book-layers",
            before: "@matomezu/base:book-content",
            after: "@matomezu/base:paper-layer",
          } as never,
          view: Layer,
        }),
        defineWidget({
          id: "q:top",
          slots: ["@matomezu/base:book-layers"],
          place: { slot: "@matomezu/base:book-layers" },
          view: Layer,
        }),
      ],
    })
    const { layout, warnings } = placeAddedWithWarnings(DEFAULT_LAYOUT, [...BUILTIN_UI, layers])
    expect(warnings.map(warningText)).toEqual([
      "W016 q: widget q:lost: place names q:nothing in slot @matomezu/base:book-layers, which is not there (not placed)",
      "W017 q: widget q:both: place in slot @matomezu/base:book-layers names both before and after (not placed)",
    ])
    expect(layout.slots["@matomezu/base:book-layers"] as readonly unknown[] | undefined).toEqual([
      "@matomezu/base:paper-layer",
      "q:over",
      "@matomezu/base:print-area-layer",
      "@matomezu/slide:slide-layer",
      "q:under",
      "@matomezu/base:book-content",
      "@matomezu/base:reference-layer",
      "@matomezu/base:bird-tool-layer",
      "@matomezu/project-glossary:term-tool-layer",
      "@matomezu/base:stand-layer",
      "@matomezu/base:note-layer",
      "@matomezu/base:mark-layer",
      "@matomezu/base:mail-layer",
      "@matomezu/base:submitted-layer",
      "@matomezu/base:background-band",
      "q:top",
    ])
    expect(checkLayout(layout, assembleUi([...BUILTIN_UI, layers]), commands, screens)).toEqual([])
  })

  test("置けないスロットと、引数の合わないメニューは型の誤り", () => {
    // @ts-expect-error 置けるスロットに無い
    defineWidget({ id: "p:x", slots: ["@matomezu/base:stage-top"], place: "@matomezu/base:stage-bottom", view: Ping })
    defineWidget({
      id: "p:y",
      slots: ["@matomezu/base:stage-top"],
      // @ts-expect-error 置けるスロットに無い（位置も書く形）
      place: { slot: "@matomezu/base:stage-bottom" },
      view: Ping,
    })
    defineWidget({
      id: "p:z",
      slots: ["@matomezu/base:stage-top"],
      // @ts-expect-error before と after は、どちらか 1 つだけ
      place: { slot: "@matomezu/base:stage-top", before: "p:a", after: "p:b" },
      view: Ping,
    })
    defineCommand({
      id: "p:arg",
      title: "Arg" as never,
      run: (_ctx, _a, _n: number) => {},
      when: () => true,
      // @ts-expect-error 引数を取るコマンドはメニューに入れられない
      place: { menus: ["@matomezu/base:stage-menu"] },
    })
  })
})

describe("組み込まれていないプラグインの物", () => {
  const LINE_CONTEXT = "@matomezu/line:line-context"
  test("持ち主のプラグインが無い物は除いて warning W010 にし、持ち主がいるのに無い物は error", () => {
    const present = new Set(BUILTIN_UI.filter(ui => ui.id !== "@matomezu/line").map(ui => ui.id))
    const { layout, warnings } = skipAbsent(DEFAULT_LAYOUT, present)
    expect(warnings.map(n => [n.code, n.plugin, n.params.kind, n.params.id])).toEqual([
      ["W010", "@matomezu/line", "contextMenu", LINE_CONTEXT],
    ])
    expect((layout.contextMenus as Record<string, unknown>)[LINE_CONTEXT]).toBeUndefined()
    // anchorMenu の持ち主のいないコマンドも除く
    const anchored = { ...DEFAULT_LAYOUT, anchorMenu: ["@matomezu/line:line-note"] }
    const noted = skipAbsent(anchored as LayoutDef, present)
    expect(noted.layout.anchorMenu).toEqual([])
    // leadMenu の持ち主のいないコマンドも除く
    const led = skipAbsent(
      { ...DEFAULT_LAYOUT, leadMenu: ["@matomezu/line:line-note"] } as unknown as LayoutDef,
      present,
    )
    expect(led.layout.leadMenu).toEqual([])
    // 右プレスボタンの並び（pickerMenu）の持ち主のいないコマンドも除く
    const buttons = skipAbsent(
      { ...DEFAULT_LAYOUT, pickerMenu: ["@matomezu/line:line-note"] } as unknown as LayoutDef,
      present,
    )
    expect(buttons.layout.pickerMenu).toEqual([])
    expect(noted.warnings.at(-1)?.params).toEqual({
      layout: DEFAULT_LAYOUT.id,
      kind: "command",
      id: "@matomezu/line:line-note",
    })
    // 線があれば何も除かない
    expect(skipAbsent(DEFAULT_LAYOUT, new Set(BUILTIN_UI.map(ui => ui.id))).warnings).toEqual([])
    // 持ち主の線はいるのに、無いコマンドを書いた（書き間違い）なら、除かずに error のまま
    const typo = {
      ...DEFAULT_LAYOUT,
      contextMenus: { ...DEFAULT_LAYOUT.contextMenus, [LINE_CONTEXT]: ["@matomezu/line:line-edt"] },
    }
    const all = skipAbsent(typo as LayoutDef, new Set(BUILTIN_UI.map(ui => ui.id)))
    expect(all.warnings).toEqual([])
    const ui = assembleUi(BUILTIN_UI)
    const commands = new Set(createMatomezu({ plugins: BUILTIN_UI }).catalog.store.commands.keys())
    expect(checkLayout(all.layout, ui, commands, screens).map(p => p.code)).toEqual(["E209"])
  })
})

test("UI マッピングを作るときに見つかった warning は、UI マッピングで除いた物の warning と一緒に useLayoutWarnings で読める", () => {
  const found = warning("W016", "q", { widget: "q:lost", slot: "@matomezu/base:book-layers", target: "q:nothing" })
  let read: readonly Warning[] = []
  const Read = () => {
    read = useLayoutWarnings()
    return null
  }
  render(
    <MatomezuProvider instance={instance()} layout={DEFAULT_LAYOUT} warnings={[found]}>
      <Read />
    </MatomezuProvider>,
  )
  expect(read).toEqual([found])
})

describe("取り込むときの UI マッピングの確かめ", () => {
  const Ping = () => <p>ping</p>
  // どのウィジェットも開かないスロットに置いてほしいと書いたプラグイン（取り込んだあとに描くと E211 で画面が止まる）
  const nowhere = definePluginUi(definePlugin({ id: "q" }), {
    widgets: [defineWidget({ id: "q:ping", slots: ["q:nowhere" as never], place: "q:nowhere" as never, view: Ping })],
  })
  const fine = definePluginUi(definePlugin({ id: "r" }), {
    widgets: [
      defineWidget({
        id: "r:ping",
        title: "Ping" as never,
        slots: ["@matomezu/base:stage-bottom"],
        place: "@matomezu/base:stage-bottom",
        view: Ping,
      }),
    ],
  })

  test("UI マッピングが食い違うプラグインは取り込むときに食い違い（E317 の details の E318）になり、食い違わない物だけなら、それで画面を描く", () => {
    const instance = createMatomezu({ plugins: BUILTIN_UI, controlCenter: BUILTIN_CONTROL_CENTER })
    showFirstBook(instance)
    const check = (builtin: readonly Plugin[], added: readonly Plugin[]) => {
      const all = [...builtin, ...added]
      shownLayout(placeAdded(DEFAULT_LAYOUT, all), all, assembleUi(builtin, added))
    }
    expect(() => instance.use([nowhere, fine], check)).toThrow(
      expect.objectContaining({
        code: "E317",
        details: [expect.objectContaining({ params: expect.objectContaining({ plugin: "q" }) })],
      }),
    )
    instance.use([fine], check)
    expect(instance.plugins.map(p => p.id as string)).toContain("r")
    render(
      <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
        <WindowRoot />
      </MatomezuProvider>,
    )
    expect(screen.getAllByText("ping").length).toBeGreaterThan(0)
  })
})

// 置き忘れの見張り: ビルトインのウィジェットは、place を書くか、置けるスロットが無いか根か、自分のプラグインのスクリーンのスロットだけか、
// でなければ既定の UI マッピングのどこかに並ぶ（並ばないと描かれない）
test("ビルトインのウィジェットは、どれも描かれる所に置かれている", () => {
  const placed = new Set<string>(Object.values(DEFAULT_LAYOUT.slots).flat())
  const unplaced = BUILTIN_UI.flatMap(p => {
    const own: readonly { id: string }[] = "screens" in p && Array.isArray(p.screens) ? p.screens : []
    const screens = new Set(own.map(s => s.id))
    return (p.ui.widgets ?? []).filter(w => {
      const slots: readonly string[] = w.slots ?? []
      if (w.place || slots.length === 0 || slots.includes("root")) return false
      if (slots.every(s => screens.has(s))) return false
      return !placed.has(w.id)
    })
  }).map(w => w.id)
  expect(unplaced).toEqual([])
})

// place は追加プラグインが置いてほしい所を書く物。ビルトインは既定の UI マッピングに並べる（規約「プラグイン」の「差し替えと UI マッピング」）
test("ビルトインのウィジェットとコマンドは place を書かない", () => {
  const widgets = BUILTIN_UI.flatMap(p => (p.ui.widgets ?? []).filter(w => w.place).map(w => w.id))
  const commands = (BUILTIN as readonly Plugin[]).flatMap(p => (p.commands ?? []).filter(c => c.place).map(c => c.id))
  // 落ちたら: place を外し、web/src/plugins/ui.ts の既定の UI マッピングに id を並べる
  expect([...widgets, ...commands]).toEqual([])
})
