// 書庫でページを選んでコマンドに渡す（library-page-choose）: 呼ぶコマンドの定義の choosesPage を読んで、名乗ったシステムフォルダで書庫を開いて選ばせ、
// 選んだページを始めたステージからそのコマンドに渡す。ビルトインにこれを使う物は data のチャートだけなので、テスト用のコマンドを base に足した組で確かめる

import { expect, test } from "bun:test"
import { recentBookScreen } from "../../../web/src/core/window"
import { BUILTIN } from "../../../web/src/plugins"
import { kit } from "../../../web/src/plugins/base/kit"
import { CHOOSES_PAGE_CHECK, LIBRARY_SCREEN } from "../../../web/src/plugins/base/library"
import { chooseLookOf, choosingNow, chosenBy } from "../../../web/src/plugins/base/library/choosing"
import { NOTHING_SHOWN } from "../../../web/src/plugins/base/library/shown-rows"
import { DOCUMENTS } from "../../../web/src/plugins/base/library/system-folders"
import { DRAWING } from "../../../web/src/plugins/page-types/drawing/drawing"
import { assemble, type Plugin } from "../../../web/src/store/plugin"
import { settleIn, sizedStore } from "../../support"

const CHOOSING = "@matomezu/base:library-choosing"
const PAGE_CHOOSE = "@matomezu/base:library-page-choose"
const CHOOSE_PLACE = "@matomezu/base:library-choose-place"
const CHOOSE_CANCEL = "@matomezu/base:library-choose-cancel"

// テスト用のコマンドが受け取った chosen（受けないようにするときは refuse を true に）
const taken: unknown[] = []
let refuse = false

// 描くページを選んで受けるコマンド（文書のフォルダで書庫を開く）と、機能台帳に無いタイプ・システムフォルダを名乗るコマンド（台帳アセンブルは warning）と、名乗らないコマンド
const takes = (id: string, choosesPage?: { pageType: string; systemFolder: string }) =>
  kit.defineCommand({
    id,
    title: "Choose a page",
    ...(choosesPage && { choosesPage }),
    run: (_ctx, _a, args: { chosen?: unknown }) => {
      taken.push(args.chosen)
    },
    when: () => true,
    accepts: (_ctx, args: { chosen?: unknown }) => !refuse && typeof args.chosen === "string",
  })
const TAKE = takes("test-take", { pageType: DRAWING.id, systemFolder: DOCUMENTS.id })
const NO_TYPE = takes("test-no-type", { pageType: "@example/absent:page", systemFolder: DOCUMENTS.id })
const NO_FOLDER = takes("test-no-folder", { pageType: DRAWING.id, systemFolder: "@matomezu/drawing:nothing" })
const UNNAMED = takes("test-unnamed")

const PLUGINS = (BUILTIN as readonly Plugin[]).map(p =>
  p.id === "@matomezu/base"
    ? ({ ...p, commands: [...(p.commands ?? []), TAKE, NO_TYPE, NO_FOLDER, UNNAMED] } as Plugin)
    : p,
)

function setup() {
  taken.length = 0
  refuse = false
  const store = sizedStore({ plugins: PLUGINS } as never)
  settleIn(store)
  const { state, actions } = store
  const command = actions.command as (at: string, id: string, ...args: unknown[]) => boolean
  const perform = actions.perform as (id: string, args: unknown, on?: unknown) => { ok: boolean; result?: unknown }
  const folders = () => state.getState().folders
  const documents = Object.values(folders()).find(f => f.folderRole === "folder" && f.systemFolder === DOCUMENTS.id)
    ?.id as string
  const made = (title: string) => {
    const done = perform("@matomezu/base:page-create", { type: DRAWING.id, folder: documents, title })
    return (done.result as { page: string }).page
  }
  expect(actions.showBook("b1")).toBe(true)
  const stage = recentBookScreen(state.getState().window)?.stages.current as string
  const library = () => state.getState().window.screens.find(s => s.def === LIBRARY_SCREEN.id)?.id
  const valueAt = (screen: string, id: string) =>
    (state.getState().pluginValues.screens[screen] as Record<string, unknown> | undefined)?.[id]
  // ブック b1 に足した 2 枚目のページ
  const second = () =>
    (perform("@matomezu/base:page-add", { type: DRAWING.id, title: "2" }, { book: "b1" }).result as { page: string })
      .page
  return { state, actions, second, command, folders, documents, made, stage, library, valueAt }
}

test("名乗ったシステムフォルダで書庫を開いて選び始め、ページを選ぶと始めたステージからコマンドに渡し、書庫を閉じる", () => {
  const { command, documents, made, stage, library, valueAt } = setup()
  const page = made("図")
  const args = { note: "a" }
  expect(command(stage, PAGE_CHOOSE, { command: TAKE.id, args })).toBe(true)
  const screen = library() as string
  expect(valueAt(screen, CHOOSING)).toEqual({
    choose: "page",
    pageType: DRAWING.id,
    stage,
    opened: "p1",
    command: TAKE.id,
    args,
  })
  expect(valueAt(screen, "@matomezu/base:library-folder")).toBe(documents)
  expect(command(screen, CHOOSE_PLACE, { entry: page })).toBe(true)
  expect(taken).toEqual([page])
  expect(library()).toBeUndefined()
})

test("コマンドが受けなければ、トーストで知らせて選んでいるまま。［取消］で選ぶのをやめて書庫を閉じる", () => {
  const { state, command, made, stage, library, valueAt } = setup()
  const page = made("図")
  expect(command(stage, PAGE_CHOOSE, { command: TAKE.id, args: {} })).toBe(true)
  const screen = library() as string
  refuse = true
  command(screen, CHOOSE_PLACE, { entry: page })
  expect(taken).toEqual([])
  expect(state.getState().toasts.at(-1)).toMatchObject({ kind: "warn" })
  expect(valueAt(screen, CHOOSING)).toMatchObject({ choose: "page" })
  expect(command(screen, CHOOSE_CANCEL)).toBe(true)
  expect(library()).toBeUndefined()
})

test("始めたステージで別のページを開くか、ステージを閉じると、選ぶのをやめる（選んでも渡さない）", () => {
  const { actions, second, command, folders, made, stage, library } = setup()
  const page = made("図")
  const other = second()
  expect(command(stage, PAGE_CHOOSE, { command: TAKE.id, args: {} })).toBe(true)
  const screen = library() as string
  actions.openPage(stage, other)
  expect(command(screen, CHOOSE_PLACE, { entry: page })).toBe(false)
  expect(taken).toEqual([])
  actions.openPage(stage, "p1")
  expect(command(screen, CHOOSE_PLACE, { entry: page })).toBe(true)
  expect(taken).toEqual([page])
  // ステージが並びに無ければ続けない
  const choosing = { choose: "page" as const, pageType: DRAWING.id, stage, opened: "p1", command: TAKE.id, args: {} }
  expect(choosingNow(folders(), [{ id: stage, opened: true, page: "p1" }], choosing)).toBe(choosing)
  expect(choosingNow(folders(), [{ id: "other", opened: true, page: "p1" }], choosing)).toBeUndefined()
})

test("名乗らないコマンド・無いタイプや無いシステムフォルダを名乗るコマンド・形の合わない引数・ステージでない所からは受けず、書庫を開かない", () => {
  const { state, command, stage, library } = setup()
  for (const id of [UNNAMED.id, NO_TYPE.id, NO_FOLDER.id])
    expect(command(stage, PAGE_CHOOSE, { command: id, args: {} })).toBe(false)
  expect(command(stage, PAGE_CHOOSE, { command: TAKE.id })).toBe(false)
  const center = state.getState().window.screens.find(s => s.def !== LIBRARY_SCREEN.id && !("stages" in s))?.id
  expect(center).toBeDefined()
  expect(command(center as string, PAGE_CHOOSE, { command: TAKE.id, args: {} })).toBe(false)
  expect(library()).toBeUndefined()
})

test("選べる行は、名乗ったタイプのページだけ（ほかのタイプのページ・フォルダは選べず、フォルダは中へ入れる）", () => {
  const { folders, documents, made } = setup()
  const page = made("図")
  const choosing = {
    choose: "page" as const,
    pageType: DRAWING.id,
    stage: "s1",
    opened: "p1",
    command: TAKE.id,
    args: {},
  }
  const typeOf = (id: string) => (id === page ? DRAWING.id : id === "p2" ? "@matomezu/slide:slide" : undefined)
  expect(chosenBy(folders(), choosing, page, NOTHING_SHOWN, typeOf, () => true)).toEqual({ page, choosing })
  expect(chosenBy(folders(), choosing, "p2", NOTHING_SHOWN, typeOf, () => true)).toBeUndefined()
  expect(chooseLookOf(folders(), choosing, documents, NOTHING_SHOWN, typeOf, () => true)).toEqual({
    chosen: undefined,
    enters: true,
  })
})

test("台帳アセンブル: 機能台帳に無いタイプ・システムフォルダを名指せば warning（持ち主が組み込まれていてもいなくても）、スクリーンのコマンドが書けば問題", () => {
  const { catalog } = assemble(PLUGINS)
  expect(catalog.store.warnings.filter(w => w.code === "W040").map(w => [w.params.id, w.params.kind])).toEqual([
    [NO_TYPE.id, "pageType"],
    [NO_FOLDER.id, "systemFolder"],
  ])
  const codes = (command: object) =>
    CHOOSES_PAGE_CHECK(catalog.core, [{ id: "@matomezu/test", commands: [command as never] }]).map(p => p.code)
  expect(codes(TAKE)).toEqual([])
  expect(codes({ ...TAKE, from: "screen" })).toEqual(["E339"])
})
