import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, render, screen } from "@testing-library/react"
import { z } from "zod"
import type { PresentationId } from "../../web/src/core/catalog"
import { definePageType } from "../../web/src/core/def/page-type"
import { definePresentation } from "../../web/src/core/def/presentation"
import { HOME_ID } from "../../web/src/core/folders"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { createBookIn } from "../../web/src/plugins/base"
import { defineMailActions, defineRecordOpener } from "../../web/src/plugins/base/ui"
import { DRAWING } from "../../web/src/plugins/page-types/drawing/drawing"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import { createMatomezu } from "../../web/src/store/create"
import { defineDialog } from "../../web/src/store/dialogs"
import { definePlugin } from "../../web/src/store/plugin"
import { defineWidget, placeAddedWithWarnings } from "../../web/src/ui/layout"
import { assembleUi, assembleUiOf, type DialogProps, definePluginUi, undeclaredUi } from "../../web/src/ui/plugin"
import { MatomezuProvider } from "../../web/src/ui/store-context"
import { WindowRoot } from "../../web/src/ui/WindowRoot"
import { showFirstBook } from "../support"

afterEach(cleanup)

// テストのプラグイン（型の core/catalog.ts は書き足さないので、インスタンスは partial で作る）
const NOTE_LOOK = definePresentation({ id: "notes:note" })
const NOTE = definePageType({
  id: "notes:note",
  version: 1,
  title: "@matomezu/drawing:Drawing",
  grouping: "none",
  paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
  items: { allowed: [] },
  actions: {},
  theme: "@matomezu/base:standard",
  themeTypes: ["@matomezu/base:diagram"],
  presentation: NOTE_LOOK.id as PresentationId,
  tokens: [],
})
const notes = definePlugin({
  id: "notes",
  pageTypes: [NOTE],
  presentations: [NOTE_LOOK],
  dialogs: [defineDialog({ id: "notes:shot", title: "@matomezu/base:Settings" })],
})
const NoteView = () => <p>note view</p>
const ShotDialog = (_: DialogProps) => <p>shot</p>
const MyNewBook = ({ onClose }: DialogProps) => (
  <button type="button" onClick={onClose}>
    my new book
  </button>
)
const notesUi = definePluginUi(notes, {
  presentationViews: { "notes:note": { view: NoteView } },
  dialogViews: { "notes:shot": ShotDialog },
  overrides: { dialogViews: { "@matomezu/base:book-new": MyNewBook } },
})

const thrown = (run: () => unknown) => {
  try {
    run()
  } catch (e) {
    return e
  }
}

describe("見た目のプラグイン", () => {
  test("追加プラグインのビューで描き、差し替えたダイアログをビルトインプラグインのコマンドが開く", () => {
    // id は n1、n2、… と振る（ブックとその最初のページの id は、重ならない）
    let made = 0
    const instance = createMatomezu({
      plugins: BUILTIN_UI,
      added: [notesUi],
      partial: true,
      controlCenter: BUILTIN_CONTROL_CENTER,
      lang: "ja",
      newId: () => `n${++made}`,
    })
    showFirstBook(instance)
    render(
      <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
        <WindowRoot />
      </MatomezuProvider>,
    )
    act(() => {
      createBookIn(instance, "s1", { into: HOME_ID, title: "メモ", page: { type: "notes:note" } as never })
    })
    expect(screen.getByText("note view")).toBeTruthy()
    act(() => instance.actions.openDialog("s1", "@matomezu/base:book-new"))
    expect(screen.getByRole("button", { name: "my new book" })).toBeTruthy()
  })

  test("見た目の表は、プラグインのビューと差し替えから作る", () => {
    const ui = assembleUi([...BUILTIN_UI, notesUi])
    const Note = ui.presentationViews.get("notes:note")?.view as typeof NoteView
    render(<Note />)
    expect(screen.getByText("note view")).toBeTruthy()
    const NewBook = ui.dialogViews.get("@matomezu/base:book-new") as typeof MyNewBook
    render(<NewBook args={undefined} onClose={() => {}} />)
    expect(screen.getByRole("button", { name: "my new book" })).toBeTruthy()
    expect(ui.dialogViews.has("@matomezu/base:binder-delete")).toBe(true)
  })

  test("インスタンスの見た目の表は、同じプラグインの配列なら組み直さず、別の配列なら組み直す。追加プラグインは追加として組む", () => {
    const instance = { plugins: [...BUILTIN_UI, notesUi], added: [notesUi] }
    expect(assembleUiOf(instance)).toBe(assembleUiOf(instance))
    expect(assembleUiOf({ ...instance, plugins: [...instance.plugins] })).not.toBe(assembleUiOf(instance))
    const checking = { ...notesUi, ui: { ...notesUi.ui, checks: [] } }
    expect(() => assembleUiOf({ plugins: [...BUILTIN_UI, checking], added: [checking] })).toThrow(/E327/)
  })

  test("コマンドのアイコンとその見せ方は自分のコマンドにだけ付けられる（ほかのプラグインのコマンドなら E307）", () => {
    const icons = definePluginUi(definePlugin({ id: "icons" }), {
      commandIcons: { "@matomezu/paper:paper-delete": <span /> },
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, icons]))).toMatchObject({ code: "E307" })
    const looks = definePluginUi(definePlugin({ id: "looks" }), {
      commandIconLooks: { "@matomezu/paper:paper-delete": "picture" },
    } as never)
    expect(thrown(() => assembleUi([...BUILTIN_UI, looks]))).toMatchObject({ code: "E307" })
  })

  test("メニューが自分で出す行は、自分のメニューにだけ書ける（ほかのプラグインのメニューなら E315）", () => {
    const rows = definePluginUi(definePlugin({ id: "rows" }), {
      contextMenuRows: { "@matomezu/base:add-page-menu": () => [] } as never,
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, rows]))).toMatchObject({ code: "E315" })
    expect(assembleUi(BUILTIN_UI).contextMenuRows.has("@matomezu/base:add-page-menu")).toBe(true)
  })

  test("ページのタイプのアイコンは自分のタイプにだけ付けられる（ほかのプラグインのタイプなら E313）。名乗らないタイプは表に入らない", () => {
    const icons = definePluginUi(definePlugin({ id: "icons" }), {
      pageTypeIcons: { "@matomezu/drawing:drawing": <span /> },
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, icons]))).toMatchObject({ code: "E313" })
    const catalog = assembleUi(BUILTIN_UI)
    expect(catalog.pageTypeIcons.has("@matomezu/drawing:drawing")).toBe(true)
    expect(catalog.pageTypeIcons.has("@matomezu/nothing:nothing")).toBe(false)
  })

  test("タイプの設定のダイアログに足す部分は、自分のタイプにだけ付けられる（ほかのプラグインのタイプなら E334）", () => {
    const panes = definePluginUi(definePlugin({ id: "panes" }), {
      pageSettingsPanes: { "@matomezu/drawing:drawing": () => null },
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, panes]))).toMatchObject({ code: "E334" })
    const own = definePlugin({ id: "own-pane", pageTypes: [{ ...DRAWING, id: "own-pane:board" }] } as never)
    const ok = definePluginUi(own, { pageSettingsPanes: { "own-pane:board": () => null } })
    expect(assembleUi([...BUILTIN_UI, ok]).pageSettingsPanes.has("own-pane:board")).toBe(true)
  })

  test("ページ作成ダイアログに足すペインは、自分のタイプにだけ付けられ（ほかのプラグインのタイプなら E341）、ダイアログを名指すタイプには付けられない（E342）", () => {
    const panes = definePluginUi(definePlugin({ id: "new-panes" }), {
      newPagePanes: { "@matomezu/drawing:drawing": () => null },
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, panes]))).toMatchObject({ code: "E341" })
    const own = definePlugin({
      id: "own-dialog",
      // ダイアログの定義は見ない（UI のアセンブルは名指しているかだけを見る）
      pageTypes: [{ ...DRAWING, id: "own-dialog:board", dialogs: { add: "own-dialog:new" } }],
    } as never)
    const named = definePluginUi(own, { newPagePanes: { "own-dialog:board": () => null } })
    expect(thrown(() => assembleUi([...BUILTIN_UI, named]))).toMatchObject({ code: "E342" })
    const catalog = assembleUi(BUILTIN_UI)
    expect(catalog.newPagePanes.has("@matomezu/tree:tree")).toBe(true)
    expect(catalog.newPagePanes.has("@matomezu/dir:dir")).toBe(true)
  })

  test("システムフォルダのアイコンは、フォルダを定義したプラグインだけが名乗れる", () => {
    const icons = definePluginUi(definePlugin({ id: "icons" }), {
      systemFolderIcons: { "@matomezu/base:documents": <span /> },
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, icons]))).toMatchObject({ code: "E321" })
  })

  test("バインダのアイコンは、入れるページのタイプを定義したプラグインだけが名乗れる", () => {
    const icons = definePluginUi(definePlugin({ id: "icons" }), {
      binderTypeIcons: { "@matomezu/slide-page:slide": <span /> },
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, icons]))).toMatchObject({ code: "E322" })
  })

  test("列挙の値のアイコンは自分が足した値にだけ付けられる（ほかのプラグインの値なら E314）", () => {
    const icons = definePluginUi(definePlugin({ id: "icons" }), {
      enumValueIcons: { "@matomezu/drawing:node-icon": <span /> },
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, icons]))).toMatchObject({ code: "E314" })
    expect(assembleUi(BUILTIN_UI).enumValueIcons.has("@matomezu/drawing:node-icon")).toBe(true)
  })

  test("並べ替え・隠せるスロットとメニューは自分の物だけ名乗れ、そこに置けるウィジェットは名前が要る。いつも出す物とビジターの窓にだけ描く物の印はビルトインプラグインだけ", () => {
    const slots = (plugin: string, slot: string, title?: string) =>
      definePluginUi(definePlugin({ id: plugin }), {
        slots: [{ id: slot as never, title: "S" as never, arrange: "both" }],
        widgets: [
          defineWidget({ id: `${plugin}:w`, slots: [slot], ...(title ? { title } : {}), view: () => null } as never),
        ],
      })
    const ui = assembleUi([...BUILTIN_UI, slots("arr", "arr:bar", "W")])
    expect(ui.arrangeable.get("arr:bar")).toEqual({ kind: "slot", title: "S" as never, plugin: "arr", arrange: "both" })
    expect(thrown(() => assembleUi([...BUILTIN_UI, slots("arr", "other:bar", "W")]))).toMatchObject({ code: "E301" })
    expect(ui.warnings).toEqual([])
    // 名前の無いウィジェットは、ビルトインプラグインの物なら E331、追加プラグインの物は置いて W046（前に入れた物を、matomezu の版を上げても開けるように）
    expect(thrown(() => assembleUi([...BUILTIN_UI, slots("arr", "arr:bar")]))).toMatchObject({ code: "E331" })
    const added = assembleUi(BUILTIN_UI, [slots("arr", "arr:bar")])
    expect(added.widgets.get("arr:w")?.title).toBeUndefined()
    expect(added.warnings).toEqual([{ code: "W046", plugin: "arr", params: { widget: "arr:w", slot: "arr:bar" } }])
    // 右プレスボタンの並びを名乗れるのはビルトインプラグインだけで（追加プラグインなら E336）、インスタンスに 1 つだけ（E335）
    const pickerMenu = definePluginUi(definePlugin({ id: "arr" }), {
      pickerMenu: { id: "arr:buttons", title: "B" as never, arrange: "both" },
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, pickerMenu]))).toMatchObject({ code: "E335" })
    expect(thrown(() => assembleUi(BUILTIN_UI, [pickerMenu]))).toMatchObject({ code: "E336" })
    const marked = definePluginUi(definePlugin({ id: "arr" }), {
      widgets: [defineWidget({ id: "arr:w", slots: [], alwaysShown: true, view: () => null } as never)],
    })
    expect(thrown(() => assembleUi(BUILTIN_UI, [marked]))).toMatchObject({ code: "E330" })
    expect(() => assembleUi([...BUILTIN_UI, marked])).not.toThrow()
    const visitors = definePluginUi(definePlugin({ id: "arr" }), {
      widgets: [defineWidget({ id: "arr:w", slots: [], visitorsOnly: true, view: () => null } as never)],
    })
    expect(thrown(() => assembleUi(BUILTIN_UI, [visitors]))).toMatchObject({ code: "E332" })
  })

  test("種類の持ち主のプラグインだけが、その種類のレコードの開き方を名乗れる（持ち主が違えば E312、同じなら通る）", () => {
    const opener = (id: string, kind: string) =>
      defineRecordOpener({ id: id as never, kind, useOpen: () => () => "opened" as const })
    const other = definePluginUi(definePlugin({ id: "icons" }), {
      widgets: [opener("icons:open-ticket", "@matomezu/taskboard:ticket")],
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, other]))).toMatchObject({ code: "E312" })
    // forKind を書かずに名乗る物は、引かれない（record-openers.test.ts）。forKind に他の種類を書けば、defineWidget で直接書いても E312
    const raw = definePluginUi(definePlugin({ id: "icons" }), {
      widgets: [
        defineWidget({
          id: "icons:raw",
          slots: [],
          forKind: "@matomezu/taskboard:ticket",
          view: () => null,
        } as never),
      ],
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, raw]))).toMatchObject({ code: "E312" })
    const own = definePluginUi(definePlugin({ id: "icons" }), { widgets: [opener("icons:open-note", "icons:note")] })
    expect(() => assembleUi([...BUILTIN_UI, own])).not.toThrow()
  })

  test("スクリーンが見せるレコードの種類は、レコードの開き方も名乗る（無ければ E139）。見た目の確かめはビルトインプラグインだけが持てる（E327）", () => {
    const screen = {
      id: "icons:note-screen",
      title: "note screen",
      aiDescription: "a note",
      props: z.strictObject({ note: z.string() }),
      showsRecord: { kind: "icons:note", idOf: (p: { note: string }) => p.note },
    }
    const opener = defineRecordOpener({ id: "icons:open-note", kind: "icons:note", useOpen: () => () => "opened" })
    const without = definePluginUi(definePlugin({ id: "icons", screens: [screen] } as never), {})
    expect(thrown(() => assembleUi([...BUILTIN_UI, without]))).toMatchObject({
      code: "E016",
      details: [{ code: "E139", params: { id: "icons:note-screen", kind: "icons:note" } }],
    })
    const opened = definePluginUi(definePlugin({ id: "icons", screens: [screen] } as never), { widgets: [opener] })
    expect(() => assembleUi([...BUILTIN_UI, opened])).not.toThrow()
    const checking = definePluginUi(definePlugin({ id: "icons" }), { checks: [() => []] })
    expect(thrown(() => assembleUi(BUILTIN_UI, [checking]))).toMatchObject({ code: "E327" })
  })

  test("郵便箱の画面の選んだ郵便のボタンも、種類の持ち主のプラグインだけが名乗れる（持ち主が違えば E312、同じなら通る）", () => {
    const actions = (id: string, mail: string) => defineMailActions({ id: id as never, mail, view: () => null })
    const ui = (widgets: ReturnType<typeof actions>[]) => definePluginUi(definePlugin({ id: "icons" }), { widgets })
    expect(
      thrown(() => assembleUi([...BUILTIN_UI, ui([actions("icons:proposal", "@matomezu/base:proposal")])])),
    ).toMatchObject({
      code: "E312",
    })
    expect(() => assembleUi([...BUILTIN_UI, ui([actions("icons:mine", "icons:mail")])])).not.toThrow()
  })

  test("見た目を結んでいないプラグイン・ビューの無い id・知らない id の差し替え・2 つの差し替えは error", () => {
    expect(thrown(() => assembleUi([...BUILTIN_UI, notes]))).toMatchObject({ code: "E203" })
    // @ts-expect-error ダイアログのビューが無い
    const missing = definePluginUi(notes, { presentationViews: { "notes:note": { view: NoteView } } })
    expect(thrown(() => assembleUi([...BUILTIN_UI, missing]))).toMatchObject({ code: "E204" })
    const unknown = definePluginUi(notes, {
      presentationViews: { "notes:note": { view: NoteView } },
      dialogViews: { "notes:shot": ShotDialog },
      // @ts-expect-error core/catalog.ts に無い id は差し替えられない
      overrides: { dialogViews: { "book.nope": MyNewBook } },
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, unknown]))).toMatchObject({ code: "E205" })
    const again = definePluginUi(definePlugin({ id: "again" }), {
      overrides: { dialogViews: { "@matomezu/base:book-new": MyNewBook } },
    })
    expect(thrown(() => assembleUi([...BUILTIN_UI, notesUi, again]))).toMatchObject({ code: "E206" })
  })

  test("見た目を結んでいないプラグインのインスタンスは、画面に置けない（型の誤り）", () => {
    const instance = createMatomezu({ plugins: BUILTIN })
    showFirstBook(instance)
    const typeOnly = () => (
      // @ts-expect-error 見た目を結んでいない
      <MatomezuProvider instance={instance} layout={DEFAULT_LAYOUT}>
        {null}
      </MatomezuProvider>
    )
    expect(typeOnly).toBeFunction()
  })
})

test("ほかの追加プラグインのウィジェットを差し替える物は、それを依存先に書いていなければ、相手が入っていても組めない物にする（依存先に書けば組める。依存先の組が無い物は確かめない）", () => {
  const tabs = definePluginUi(definePlugin({ id: "tabs" }), {
    widgets: [
      defineWidget({
        id: "tabs:bar" as never,
        slots: ["@matomezu/base:stage-top"],
        title: "Bar" as never,
        view: () => null,
      }),
    ],
  })
  const skin = definePluginUi(definePlugin({ id: "skin" }), {
    // @ts-expect-error ほかの追加プラグインのウィジェットは、型に無い
    overrides: { widgets: { "tabs:bar": () => null } },
  })
  expect(() => assembleUi([...BUILTIN_UI, tabs, skin])).not.toThrow()
  const [found] = undeclaredUi(BUILTIN_UI, [tabs, skin], { tabs: [], skin: [] })
  expect(found?.plugin).toBe("skin")
  expect(found?.reason).toMatch(/^E326 plugin skin: .*\n {2}E205 plugin skin: overrides unknown widget tabs:bar/)
  expect(undeclaredUi(BUILTIN_UI, [tabs, skin], { tabs: [], skin: ["tabs"] })).toEqual([])
  expect(undeclaredUi(BUILTIN_UI, [tabs, skin], { tabs: [] })).toEqual([])
})

test("ビルトインプラグインは、見た目の台帳アセンブルと既定の UI マッピングへの配置でも warning を出さない", () => {
  expect(assembleUi(BUILTIN_UI).warnings).toEqual([])
  expect(placeAddedWithWarnings(DEFAULT_LAYOUT, BUILTIN_UI).warnings).toEqual([])
})
