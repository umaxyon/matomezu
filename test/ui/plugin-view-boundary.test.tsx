import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import type { PresentationId } from "../../web/src/core/catalog"
import { definePageType } from "../../web/src/core/def/page-type"
import { definePresentation } from "../../web/src/core/def/presentation"
import { HOME_ID } from "../../web/src/core/folders"
import { NO_PAGE } from "../../web/src/core/stage"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { createBookIn } from "../../web/src/plugins/base"
import { SheetContent } from "../../web/src/plugins/base/print-preview/SheetLayers"
import { EnabledPluginsSetting } from "../../web/src/plugins/base/settings/EnabledPluginsSetting"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import { createMatomezu } from "../../web/src/store/create"
import { defineDialog } from "../../web/src/store/dialogs"
import { definePlugin } from "../../web/src/store/plugin"
import { takeStoppedViews } from "../../web/src/testing"
import { defineWidget, type LayoutDef, placeAdded } from "../../web/src/ui/layout"
import { type AnyPluginUi, assembleUi, definePluginUi, NO_HELP } from "../../web/src/ui/plugin"
import { PluginViewBoundary } from "../../web/src/ui/plugin-view-boundary"
import { MatomezuProvider } from "../../web/src/ui/store-context"
import { usePage } from "../../web/src/ui/view-hooks"
import { WindowRoot } from "../../web/src/ui/WindowRoot"
import { SAMPLE_BOOKS } from "../sample-books"
import { showFirstBook } from "../support"

afterEach(cleanup)

const Boom = (): never => {
  throw new Error("boom")
}

function renderWith(plugin: AnyPluginUi, log?: (text: string, ...more: unknown[]) => void) {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [plugin],
    partial: true,
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: SAMPLE_BOOKS,
    lang: "ja",
    ...(log ? { log } : {}),
  })
  showFirstBook(instance)
  render(
    <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return instance
}

describe("描くときに投げたプラグインの物", () => {
  test("投げたウィジェットだけを止めて印を出し、同じスロットのほかのウィジェットと画面は描く。止めた事はインスタンスの log に残す", () => {
    const Ping = () => <p>ping</p>
    const lines: string[] = []
    renderWith(
      definePluginUi(definePlugin({ id: "w" }), {
        widgets: [
          defineWidget({ id: "w:boom", slots: ["root"], place: "root", view: Boom }),
          defineWidget({ id: "w:ping", slots: ["root"], place: "root", view: Ping }),
        ],
      }),
      (text, error) => lines.push(`${text}: ${(error as Error).message}`),
    )
    expect(screen.getByText("ping")).toBeTruthy()
    expect(screen.getByText("⚠ 表示できません")).toBeTruthy()
    expect(screen.getByText("wでエラーが起きました")).toBeTruthy()
    expect(screen.getAllByRole("tablist").length).toBeGreaterThan(0)
    expect(lines).toEqual([`matomezu: a plugin's view stopped: w widget w:boom: boom`])
  })

  test("投げたプレゼンテーションのビューだけを止めて印を出し、ページの外の画面は描く", () => {
    const look = definePresentation({ id: "notes:note" })
    const note = definePageType({
      id: "notes:note",
      version: 1,
      title: "@matomezu/drawing:Drawing",
      grouping: "none",
      paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
      items: { allowed: [] },
      actions: {},
      theme: "@matomezu/base:standard",
      themeTypes: ["@matomezu/base:diagram"],
      presentation: look.id as PresentationId,
      tokens: [],
    })
    const instance = renderWith(
      definePluginUi(definePlugin({ id: "notes", pageTypes: [note], presentations: [look] }), {
        presentationViews: { "notes:note": { view: Boom } },
      }),
    )
    act(() => {
      createBookIn(instance, "s1", { into: HOME_ID, title: "メモ", page: { type: "notes:note" } as never })
    })
    expect(screen.getByText("notesでエラーが起きました")).toBeTruthy()
    expect(screen.getAllByRole("tablist").length).toBeGreaterThan(0)
    expect(takeStoppedViews()).toEqual([`matomezu: a plugin's view stopped: notes presentation notes:note: boom`])
  })

  test("投げたダイアログはすぐ閉じる", () => {
    const instance = renderWith(
      definePluginUi(
        definePlugin({ id: "w", dialogs: [defineDialog({ id: "w:shot", title: "@matomezu/base:Settings" })] }),
        {
          dialogViews: { "w:shot": Boom },
        },
      ),
    )
    act(() => instance.actions.openDialog("s1", "w:shot" as never, undefined as never))
    expect(instance.state.getState().dialog).toBeNull()
    expect(takeStoppedViews()).toEqual([`matomezu: a plugin's view stopped: w dialog w:shot: boom`])
  })

  test("右クリックのメニューの自分の行を出すフックが投げたら、その行を出さず、ほかに行が無ければメニューを閉じる", () => {
    const instance = renderWith(
      definePluginUi(definePlugin({ id: "w" }), {
        contextMenuRows: {
          "w:menu": () => {
            throw new Error("boom")
          },
        },
      } as never),
    )
    act(() => instance.actions.openContextMenu("s1", "w:menu", undefined, { x: 0, y: 0 }))
    expect(instance.state.getState().contextMenu).toBeNull()
    expect(screen.queryByRole("menu")).toBeNull()
    expect(takeStoppedViews()).toEqual([`matomezu: a plugin's view stopped: w contextMenuRows w:menu: boom`])
  })

  test("プレゼンテーションのビューが 1 つのページで止まっても、ほかのページに替えると描く", () => {
    const look = definePresentation({ id: "notes:note" })
    const note = definePageType({
      id: "notes:note",
      version: 1,
      title: "@matomezu/drawing:Drawing",
      grouping: "none",
      paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
      items: { allowed: [] },
      actions: {},
      theme: "@matomezu/base:standard",
      themeTypes: ["@matomezu/base:diagram"],
      presentation: look.id as PresentationId,
      tokens: [],
    })
    let first = ""
    const Note = () => {
      const page = usePage()
      const id = page === NO_PAGE ? "" : page.id
      if (!first) first = id
      if (id === first) throw new Error("boom")
      return <p>second page</p>
    }
    const instance = renderWith(
      definePluginUi(definePlugin({ id: "notes", pageTypes: [note], presentations: [look] }), {
        presentationViews: { "notes:note": { view: Note } },
      }),
    )
    act(() => {
      createBookIn(instance, "s1", { into: HOME_ID, title: "メモ", page: { type: "notes:note" } as never })
    })
    expect(screen.getByText("notesでエラーが起きました")).toBeTruthy()
    takeStoppedViews()
    act(() => {
      const books = instance.state.getState().books as Record<string, { title: string }>
      const book = Object.keys(books).find(id => books[id]!.title === "メモ")!
      const added = (
        instance.actions as unknown as {
          perform(id: string, a: object, on: { book: string }): { result: { page: string } }
        }
      ).perform("@matomezu/base:page-add", { type: "notes:note", title: "2" }, { book })
      instance.actions.openPage("s1", added.result.page)
    })
    expect(screen.getByText("second page")).toBeTruthy()
    expect(screen.queryByText("notesでエラーが起きました")).toBeNull()
  })
})

describe("止めた所の印（スロット stopped）", () => {
  test("印のウィジェットが投げたら、印の印は出さず、ほかの印は描く", () => {
    const Ping = () => <p>ping</p>
    const instance = createMatomezu({
      plugins: BUILTIN_UI,
      added: [
        definePluginUi(definePlugin({ id: "w" }), {
          widgets: [
            defineWidget({ id: "w:boom", slots: ["root"], place: "root", view: Boom }),
            defineWidget({ id: "w:bad-mark", slots: ["stopped"], view: Boom }),
            defineWidget({ id: "w:ping-mark", slots: ["stopped"], view: Ping }),
          ],
        }),
      ],
      partial: true,
      controlCenter: BUILTIN_CONTROL_CENTER,
      lang: "ja",
    })
    const layout = {
      id: "marks",
      slots: { root: ["w:boom"], stopped: ["w:bad-mark", "w:ping-mark"] },
      menus: {},
    } as unknown as LayoutDef
    render(
      <MatomezuProvider instance={instance} layout={layout}>
        <WindowRoot />
      </MatomezuProvider>,
    )
    expect(screen.getAllByText("ping").length).toBe(1)
    expect(screen.queryByText("⚠ 表示できません")).toBeNull()
    expect(takeStoppedViews().sort()).toEqual([
      "matomezu: a plugin's view stopped: w widget w:bad-mark: boom",
      "matomezu: a plugin's view stopped: w widget w:boom: boom",
    ])
  })
})

describe("設定のプラグインの行", () => {
  test("この窓で描く所が止まった追加プラグインの行に、警告を出す", () => {
    const added = [
      definePluginUi(definePlugin({ id: "w" }), {
        widgets: [defineWidget({ id: "w:boom", slots: ["root"], place: "root", view: Boom })],
      }),
      definePluginUi(definePlugin({ id: "v" }), {}),
    ]
    const instance = createMatomezu({
      plugins: BUILTIN_UI,
      added,
      partial: true,
      controlCenter: BUILTIN_CONTROL_CENTER,
      lang: "ja",
    })
    render(
      <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
        <WindowRoot />
        <EnabledPluginsSetting
          label="プラグイン"
          help={NO_HELP}
          value={["w", "v"]}
          onChange={() => {}}
          onReset={() => {}}
        />
      </MatomezuProvider>,
    )
    const warned = screen.getAllByText("⚠ この画面で、描くときにエラーが起きました（読み直すと消えます）")
    expect(warned.length).toBe(1)
    // 問題の行は、行の右の列（label の外）に並ぶので、その上の行全体の文を見る
    expect(warned[0]!.parentElement?.parentElement?.textContent).toContain("w")
    expect(warned[0]!.parentElement?.parentElement?.textContent).not.toContain("v ")
    takeStoppedViews()
  })

  test("いくつものプラグインの物を合わせて描く所が止まったら、どのプラグインも止まったと覚える", () => {
    const instance = createMatomezu({ plugins: BUILTIN_UI, partial: true, controlCenter: BUILTIN_CONTROL_CENTER })
    render(
      <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
        <PluginViewBoundary origin={{ plugin: "a b", kind: "widget", id: "a:x b:y" }} fallback={null}>
          <Boom />
        </PluginViewBoundary>
      </MatomezuProvider>,
    )
    expect([...instance.state.getState().stoppedPlugins]).toEqual(["a", "b"])
    takeStoppedViews()
  })
})

describe("ほかのプラグインの描く物を描く所", () => {
  test("印刷区画のビューが投げたら、その所にプレゼンテーションを出したプラグインの印を出す", () => {
    const look = definePresentation({ id: "notes:note" })
    const note = definePageType({
      id: "notes:note",
      version: 1,
      title: "@matomezu/drawing:Drawing",
      grouping: "none",
      paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
      items: { allowed: [] },
      actions: {},
      theme: "@matomezu/base:standard",
      themeTypes: ["@matomezu/base:diagram"],
      presentation: look.id as PresentationId,
      tokens: [],
    })
    const added = [
      definePluginUi(definePlugin({ id: "notes", pageTypes: [note], presentations: [look] }), {
        presentationViews: { "notes:note": { view: () => null, printSheet: Boom } },
      }),
    ]
    const instance = createMatomezu({
      plugins: BUILTIN_UI,
      added,
      partial: true,
      controlCenter: BUILTIN_CONTROL_CENTER,
      lang: "ja",
    })
    render(
      <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
        <SheetContent
          page={{ id: "p1", type: "notes:note" } as never}
          column={0}
          row={0}
          paper={{ w: 100, h: 100 }}
          background
          measured={undefined}
          zoom={1}
        />
      </MatomezuProvider>,
    )
    expect(screen.getByText("notesでエラーが起きました")).toBeTruthy()
    expect(takeStoppedViews()).toEqual([
      `matomezu: a plugin's view stopped: notes @matomezu/base:print-sheet notes:note: boom`,
    ])
  })

  test("止めた物のプラグインを書かなければ、id の持ち主を出す", () => {
    const instance = createMatomezu({
      plugins: BUILTIN_UI,
      partial: true,
      controlCenter: BUILTIN_CONTROL_CENTER,
      lang: "ja",
    })
    render(
      <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
        <PluginViewBoundary origin={{ kind: "w:tile", id: "@ex/game:area" }}>
          <Boom />
        </PluginViewBoundary>
      </MatomezuProvider>,
    )
    expect(screen.getByText("@ex/gameでエラーが起きました")).toBeTruthy()
    expect(takeStoppedViews()).toEqual([`matomezu: a plugin's view stopped: @ex/game w:tile @ex/game:area: boom`])
  })
})

// 組み込みのプラグインの描く物を、全部投げる物に替えて組む（種類ごとに、止めた物と止めたときに描く物を確かめる）
const BoomNode = (): never => {
  throw new Error("boom")
}
const throwing = (ui: Record<string, unknown>): Record<string, unknown> => {
  const views = (r: unknown, f: (v: Record<string, unknown>) => unknown) =>
    Object.fromEntries(Object.entries((r ?? {}) as Record<string, Record<string, unknown>>).map(([k, v]) => [k, f(v)]))
  const icons = (r: unknown) => Object.fromEntries(Object.keys((r ?? {}) as object).map(k => [k, <BoomNode key={k} />]))
  return {
    ...ui,
    presentationViews: views(ui.presentationViews, v => ({ ...v, view: Boom })),
    items: views(ui.items, v => ({ ...v, view: Boom, icon: <BoomNode /> })),
    connectors: views(ui.connectors, v => ({ ...v, view: Boom, ...(v.overlay ? { overlay: Boom } : {}) })),
    settingViews: views(ui.settingViews, v => ({ ...v, control: Boom })),
    userSettingViews: views(ui.userSettingViews, v => ({ ...v, control: Boom })),
    dialogViews: views(ui.dialogViews, () => Boom),
    widgets: ((ui.widgets ?? []) as { view: unknown }[]).map(w => ({ ...w, view: Boom })),
    commandIcons: icons(ui.commandIcons),
    toolIcons: icons(ui.toolIcons),
    pageTypeIcons: icons(ui.pageTypeIcons),
    binderTypeIcons: icons(ui.binderTypeIcons),
    systemFolderIcons: icons(ui.systemFolderIcons),
    enumValueIcons: icons(ui.enumValueIcons),
  }
}

describe("組んだ画面の物は、どの種類も投げたらそこで止める", () => {
  const ui = assembleUi(BUILTIN_UI.map(p => ({ ...p, ui: throwing(p.ui as never) })) as never)
  const first = <V,>(m: ReadonlyMap<string, V>): [string, V] => [...m.entries()][0]!
  const stopped = (kind: string, id: string) => {
    const lines = takeStoppedViews()
    expect(lines.length).toBe(1)
    expect(lines[0]).toContain(` ${kind} ${id}: boom`)
  }
  test("ウィジェット・プレゼンテーション・設定・利用者の設定は、インスタンスの外では何も描かない", () => {
    for (const [kind, [id, View]] of [
      ["widget", first(new Map([...ui.widgets].map(([k, w]) => [k, w.view])))],
      ["presentation", first(new Map([...ui.presentationViews].map(([k, v]) => [k, v.view])))],
      ["setting", first(new Map([...ui.settingViews].map(([k, v]) => [k, v.control])))],
      ["userSetting", first(new Map([...ui.userSettingViews].map(([k, v]) => [k, v.control])))],
    ] as const) {
      const C = View as unknown as (p: object) => ReactNode
      const { container } = render(<C />)
      expect(container.textContent).toBe("")
      stopped(kind, id)
      cleanup()
    }
  })
  test("アイテムのビューとアイコン・つなぐものの overlay は何も描かず、つなぐもののビューは形の並びだけを描く", () => {
    const [itemId, item] = first(ui.items)
    const ItemView = item.view as unknown as (p: object) => ReactNode
    expect(render(<ItemView />).container.textContent).toBe("")
    stopped("item", itemId)
    expect(render(<span>{item.icon}</span>).container.textContent).toBe("")
    stopped("itemIcon", itemId)
    cleanup()
    const [lineId, line] = first(new Map([...ui.connectors].filter(([, c]) => c.overlay)))
    const LineView = line.view as unknown as (p: { children: ReactNode }) => ReactNode
    expect(render(<LineView>shapes</LineView>).container.textContent).toBe("shapes")
    stopped("connector", lineId)
    const Overlay = line.overlay as unknown as (p: object) => ReactNode
    expect(render(<Overlay />).container.textContent).toBe("")
    stopped("connectorOverlay", lineId)
  })
  test("ダイアログは閉じる", () => {
    const [id, Dialog] = first(ui.dialogViews)
    let closed = false
    const D = Dialog as unknown as (p: { onClose: () => void }) => ReactNode
    render(
      <D
        onClose={() => {
          closed = true
        }}
      />,
    )
    expect(closed).toBe(true)
    stopped("dialog", id)
  })
  test("アイコンは何も描かない", () => {
    for (const [kind, map] of [
      ["commandIcon", ui.commandIcons],
      ["tool", ui.toolIcons],
      ["pageTypeIcon", ui.pageTypeIcons],
      ["binderTypeIcon", ui.binderTypeIcons],
      ["systemFolderIcon", ui.systemFolderIcons],
      ["enumValueIcon", ui.enumValueIcons],
    ] as const) {
      const [id, icon] = first(map as ReadonlyMap<string, unknown>)
      const node = (typeof icon === "object" && icon !== null && "closed" in icon ? icon.closed : icon) as ReactNode
      expect(render(<span>{node}</span>).container.textContent).toBe("")
      stopped(kind, id)
      cleanup()
    }
  })
})
