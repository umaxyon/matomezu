// 書庫の画面のツリー: 描いた行の並びが、キーの矢印が使う並び（tree.ts の treeRowsOf）と同じ

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { withSystemFolders } from "../../../web/src/core/entries"
import { HOME_ID } from "../../../web/src/core/folders"
import { LIBRARY_FOUND_SCOPE, LIBRARY_TREE_SCOPE } from "../../../web/src/plugins/base/library/keys"
import { NOTHING_SHOWN } from "../../../web/src/plugins/base/library/shown-rows"
import {
  FOLLOW_OFF,
  LIBRARY_FOLDER,
  LIBRARY_FOLLOW_OFF,
  LIBRARY_LIST_KEPT,
  LIBRARY_QUERY,
  LIBRARY_TREE_WIDTH,
  LIBRARY_UNFOLDED,
} from "../../../web/src/plugins/base/library/state"
import { treeRowsOf } from "../../../web/src/plugins/base/library/tree"
import { DEFAULT_TREE_WIDTH } from "../../../web/src/plugins/base/library/tree-width"
import { pluginValueOf, WINDOW_PLACE } from "../../../web/src/store/plugin-state"
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../../lineup"
import { renderScreen } from "../../screen"
import { sequence } from "../../support"

afterEach(cleanup)

test("ツリーに描いた行の並びは、treeRowsOf の並びと同じ（フォルダ・ブック・バインダの中を出しても）", () => {
  const store = renderScreen()
  const perform = store.actions.perform as (id: string, args: unknown) => { ok: boolean; result?: unknown }
  const folder = (title: string, into: string = HOME_ID) =>
    (perform("@matomezu/base:folder-create", { title, into }).result as { folder: string }).folder
  act(() => {
    const a = folder("外")
    folder("中", a)
  })
  fireEvent.click(screen.getAllByRole("button", { name: "書庫", hidden: true })[0] as HTMLElement)
  const tree = within(screen.getByRole("navigation", { name: "フォルダ", hidden: true }))
  // 閉じている行を、出なくなるまで順に開く（書庫ホームは開いている）
  for (;;) {
    const closed = tree.queryAllByRole("button", { name: /の中を出す$/, hidden: true })[0]
    if (!closed) break
    fireEvent.click(closed)
  }
  const s = store.state.getState()
  const center = s.window.screens.find(x => x.stages === undefined)?.id as string
  const unfolded = pluginValueOf(s.pluginValues, center, LIBRARY_UNFOLDED) ?? []
  expect(unfolded.length).toBeGreaterThan(3)
  const drawn = tree.getAllByRole("button", { hidden: true }).flatMap(b => b.dataset.libraryRow ?? [])
  expect(drawn).toEqual(treeRowsOf(s.folders, unfolded, false, NOTHING_SHOWN).map(r => r.id))
})

test("ツリーの幅は窓のプラグイン状態の値で、境目のダブルクリックで値を消して既定の幅に戻す", () => {
  const store = renderScreen()
  fireEvent.click(screen.getAllByRole("button", { name: "書庫", hidden: true })[0] as HTMLElement)
  // ツリー（nav）の親が左の列、その親が書庫の画面
  const library = () =>
    screen.getByRole("navigation", { name: "フォルダ", hidden: true }).parentElement?.parentElement as HTMLElement
  expect(library().style.getPropertyValue("--library-tree-width")).toBe(`${DEFAULT_TREE_WIDTH}px`)
  act(() => store.setPluginState(LIBRARY_TREE_WIDTH.id, WINDOW_PLACE, 400))
  expect(library().style.getPropertyValue("--library-tree-width")).toBe("400px")
  fireEvent.doubleClick(library().querySelector("[data-tree-splitter]") as HTMLElement)
  expect(pluginValueOf(store.state.getState().pluginValues, WINDOW_PLACE, LIBRARY_TREE_WIDTH)).toBeUndefined()
  expect(library().style.getPropertyValue("--library-tree-width")).toBe(`${DEFAULT_TREE_WIDTH}px`)
})

test("書庫ではシステムフォルダごとのアイコンを出し、ツリーを開いても同じ絵を使う", () => {
  const store = renderScreen()
  const perform = store.actions.perform as (id: string, args: unknown) => { ok: boolean }
  act(() => {
    expect(perform("@matomezu/base:folder-create", { title: "普通のフォルダ", into: HOME_ID }).ok).toBe(true)
    const state = store.state.getState()
    const filled = withSystemFolders(state, store.catalog.core, sequence("system-folder"))
    if (!filled) throw new Error("no system folders")
    store.receive(
      {
        pages: Object.values(filled.next.pages),
        folders: Object.values(filled.next.folders),
        settings: { ...state.settings, "@matomezu/base:lang": "matomezu:ja" },
      },
      [],
    )
  })
  fireEvent.click(screen.getAllByRole("button", { name: "書庫", hidden: true })[0] as HTMLElement)
  const tree = within(screen.getByRole("navigation", { name: "フォルダ", hidden: true }))
  const icon = (name: string) => tree.getByRole("button", { name, hidden: true }).querySelector("svg")
  expect(icon("普通のフォルダ")?.querySelector('[fill="#D4A13B"]')).toBeTruthy()
  for (const [name, fill] of [
    ["ドキュメント", "#657B98"],
    ["ワークルーム", "#775AA7"],
    ["画像", "#377E68"],
  ] as const) {
    const before = icon(name)
    expect(before?.querySelector(`[fill="${fill}"]`)).toBeTruthy()
    const markup = before?.outerHTML
    fireEvent.click(tree.getByRole("button", { name: `${name} の中を出す`, hidden: true }))
    expect(icon(name)?.outerHTML).toBe(markup)
  }
})

test("書庫ではスライド全体にスクリーン、個別のページに横長の用紙を描く", () => {
  const slide = testBinder("slides", "スライド", SLIDE, withSlide(testPage(SLIDE), []))
  renderScreen({ books: [testBook("b1", "テストブック", [slide])] })
  const screenStand = 'path[d="M12 18v4m-4 0h8"]'
  expect(screen.getByRole("tab", { name: "スライド" }).querySelector(screenStand)).toBeTruthy()
  fireEvent.click(screen.getAllByRole("button", { name: "書庫", hidden: true })[0] as HTMLElement)
  const tree = within(screen.getByRole("navigation", { name: "フォルダ", hidden: true }))
  const expand = (name: string) => {
    const button = tree.queryByRole("button", { name: `${name} の中を出す`, hidden: true })
    if (button) fireEvent.click(button)
  }
  expand("テストブック")
  const deck = tree.getByRole("button", { name: "スライド", hidden: true })
  expect(deck.querySelector(screenStand)).toBeTruthy()
  expand("スライド")
  const page = tree.getByRole("button", { name: "ページ 1", hidden: true })
  expect(page.querySelector('path[d="M16 4v6h6Z"]')).toBeTruthy()
  expect(page.querySelector(screenStand)).toBeNull()
})

test("ツリーのフォルダの行を押すと、検索・出したままの一覧をやめて中へ入り、追う間はその中も出す（追わなければ道だけ）。検索の結果の行を押しても、検索は保つ", () => {
  const store = renderScreen()
  const perform = store.actions.perform as (id: string, args: unknown) => { ok: boolean; result?: unknown }
  const folder = (title: string, into: string = HOME_ID) =>
    (perform("@matomezu/base:folder-create", { title, into }).result as { folder: string }).folder
  let outer = ""
  let inner = ""
  act(() => {
    outer = folder("外側")
    inner = folder("内側", outer)
  })
  fireEvent.click(screen.getAllByRole("button", { name: "書庫", hidden: true })[0] as HTMLElement)
  const center = store.state.getState().window.screens.find(x => x.stages === undefined)?.id as string
  const value = <T,>(of: { id: string }) => pluginValueOf(store.state.getState().pluginValues, center, of as never) as T
  const press = (id: string, scope: string) =>
    fireEvent.click(document.querySelector(`[data-library-row="${id}"][data-key-scope="${scope}"]`) as HTMLElement)
  // 検索の結果のフォルダの行を押す: その中身を出すが、検索は保つ
  act(() => store.setPluginState(LIBRARY_QUERY.id, center, "外側"))
  press(outer, LIBRARY_FOUND_SCOPE)
  expect(value(LIBRARY_FOLDER)).toBe(outer)
  expect(value(LIBRARY_QUERY)).toBe("外側")
  // ツリーのフォルダの行を押す: 検索も出したままの一覧もやめ、追う間（既定）はその行の中も出す
  act(() => store.setPluginState(LIBRARY_LIST_KEPT.id, center, HOME_ID))
  press(outer, LIBRARY_TREE_SCOPE)
  expect(value(LIBRARY_QUERY)).toBeUndefined()
  expect(value(LIBRARY_LIST_KEPT)).toBeUndefined()
  expect(value<string[]>(LIBRARY_UNFOLDED)).toContain(outer)
  // 追わなければ、押した行の中は出さない
  act(() => store.setPluginState(LIBRARY_FOLLOW_OFF.id, WINDOW_PLACE, FOLLOW_OFF))
  press(inner, LIBRARY_TREE_SCOPE)
  expect(value(LIBRARY_FOLDER)).toBe(inner)
  expect(value<string[]>(LIBRARY_UNFOLDED)).not.toContain(inner)
})
