import { expect, test } from "bun:test"
import type { MatomezuError } from "../../web/src/core/errors"
import { defineMessages } from "../../web/src/core/i18n/messages"
import { NO_KEY_CHANGES } from "../../web/src/core/keys"
import { warningText } from "../../web/src/core/warnings"
import { BUILTIN } from "../../web/src/plugins"
import { defineCommand, defineScreenCommand } from "../../web/src/store/commands/def"
import { createMatomezu } from "../../web/src/store/create"
import {
  BASE_KEY_SCOPES,
  type DefaultKey,
  inspectKey,
  type KeyDef,
  keyScopes,
  keyShownFor,
  keysOf,
  keyTable,
  keyTargetOf,
} from "../../web/src/store/keys"
import { pluginKit } from "../../web/src/store/kit"
import { definePlugin, warningsOf } from "../../web/src/store/plugin"
import { NO_BOOK_SCREEN, newStore } from "../support"

const def = (key: string, command: string, plugin: string, builtin = false, scope = "stage"): DefaultKey => ({
  id: `${plugin}:${scope}-${key}`,
  binding: { key, command, scope },
  plugin,
  builtin,
})

test("同じ範囲・同じキーは 利用者 → ビルトインプラグイン → 追加プラグインの id の順に並べ、先頭の行だけが効く", () => {
  const defaults = [
    def("D", "b:dup", "b"),
    def("Delete", "@matomezu/paper:paper-delete", "@matomezu/paper", true),
    def("Delete", "a:del", "a"),
    def("D", "a:dup", "a"),
    def("E", "b:edit", "b"),
  ]
  const table = keyTable(defaults, NO_KEY_CHANGES)
  // 追加プラグインは読み込んだ順でなく id の順（a が b より先）。同じプラグインの中は書いた順
  expect(table.active.map(e => e.binding.command)).toEqual([
    "@matomezu/paper:paper-delete",
    "a:del",
    "a:dup",
    "b:dup",
    "b:edit",
  ])
  expect(table.dropped).toEqual([])
  expect(inspectKey(table, { scope: "stage", key: "Delete" }).value).toBe("@matomezu/paper:paper-delete")
  expect(inspectKey(table, { scope: "stage", key: "D" }).value).toBe("a:dup")
  // 利用者が足した行はビルトインプラグインに勝ち、後に足したものが先
  const user = keyTable(defaults, {
    added: [
      { key: "Delete", command: "x:one", scope: "stage" },
      { key: "Delete", command: "x:two", scope: "stage" },
    ],
    removed: [],
  })
  expect(inspectKey(user, { scope: "stage", key: "Delete" })).toMatchObject({
    value: "x:two",
    decidedBy: { source: "key", from: "user" },
  })
  expect(inspectKey(user, { scope: "stage", key: "Delete" }).steps.map(s => [s.value, s.from])).toEqual([
    ["x:two", expect.objectContaining({ from: "user" })],
    ["x:one", expect.objectContaining({ from: "user" })],
    ["@matomezu/paper:paper-delete", expect.objectContaining({ from: "builtin" })],
    ["a:del", expect.objectContaining({ from: "plugin", plugin: "a" })],
  ])
})

test("キーを変えるのは、既定の行を外して新しい行を足す。当たる先の無い変更は残すが効かない", () => {
  const defaults = [def("Delete", "@matomezu/paper:paper-delete", "@matomezu/paper", true)]
  const table = keyTable(defaults, {
    added: [
      { key: "Mod+Backspace", command: "@matomezu/paper:paper-delete", scope: "stage" },
      { key: "X", command: "gone:command", scope: "stage" },
    ],
    removed: [
      { key: "Delete", command: "@matomezu/paper:paper-delete", scope: "stage" },
      { key: "Q", command: "gone:other", scope: "stage" },
    ],
  })
  expect(keysOf(table, "@matomezu/paper:paper-delete").map(e => e.binding.key)).toEqual(["Mod+Backspace"])
  expect(table.dropped).toMatchObject([{ reason: "removed", entry: { binding: { key: "Delete" } } }])
})

test("キーの表示は、自分に効いている行が無ければ keyLabelFrom のコマンドの行を借り、利用者がそのキーを替えれば追う", () => {
  const commands = new Map([["p:menu-paste", { keyLabelFrom: "p:key-paste" }]])
  const defaults = [def("Mod+V", "p:key-paste", "p", true)]
  const shown = (table: ReturnType<typeof keyTable>, command: string) =>
    keyShownFor(table, commands, command)?.binding.key
  expect(shown(keyTable(defaults, NO_KEY_CHANGES), "p:menu-paste")).toBe("Mod+V")
  const changed = keyTable(defaults, {
    added: [{ key: "Mod+Shift+V", command: "p:key-paste", scope: "stage" }],
    removed: [{ key: "Mod+V", command: "p:key-paste", scope: "stage" }],
  })
  expect(shown(changed, "p:menu-paste")).toBe("Mod+Shift+V")
  // 自分に効いている行があれば、そちらを出す
  const own = keyTable([...defaults, def("Mod+B", "p:menu-paste", "p", true)], NO_KEY_CHANGES)
  expect(shown(own, "p:menu-paste")).toBe("Mod+B")
  // 借りるのは表示だけ（借り先のキーは、借りたコマンドの行にならない）
  expect(keysOf(keyTable(defaults, NO_KEY_CHANGES), "p:menu-paste")).toEqual([])
})

test("範囲は狭いものから引き、右クリックのメニュー・右プレスメニュー・ダイアログが開いている間はほかを見ない", () => {
  expect(keyScopes({ menu: false, dialog: false }, ["a:panel"])).toEqual(["a:panel", "stage", "global"])
  expect(keyScopes({ menu: false, dialog: true })).toEqual(["dialog"])
  expect(keyScopes({ menu: true, dialog: true })).toEqual(["menu"])
  // 右プレスメニューが開いている間は picker だけ（焦点を取らないので、押した所の要素が名乗った範囲・プレゼンテーションの範囲・stage・global は見ない）
  expect(keyScopes({ menu: false, picker: true, dialog: false }, ["a:panel"], "b:view")).toEqual(["picker"])
  // カレントのステージのプレゼンテーションが名乗った範囲は、押した所の範囲のあと、ステージの範囲の前（ダイアログ・メニューの間は探さない）
  expect(keyScopes({ menu: false, dialog: false }, ["a:panel"], "b:view")).toEqual([
    "a:panel",
    "b:view",
    "stage",
    "global",
  ])
  expect(keyScopes({ menu: false, dialog: true }, [], "b:view")).toEqual(["dialog"])
  // カレントスクリーンがステージを並べないスクリーンの間は、ステージの範囲・global・プレゼンテーションの範囲を引かず、screen を引く（ダイアログとメニューは先）
  expect(keyScopes({ menu: false, dialog: false, center: true }, ["a:panel"], "b:view")).toEqual(["a:panel", "screen"])
  expect(keyScopes({ menu: false, dialog: true, center: true })).toEqual(["dialog"])
  // テキストFormが名乗った範囲だけで引くときは、ほかの範囲を見ない
  expect(keyScopes({ menu: false, dialog: false }, ["a:field"], "b:view", "named")).toEqual(["a:field"])
})

test("押したキーの宛先は、右クリックのメニューを開いた場所 → 右プレスメニューを開いたステージ → ダイアログを開いたステージ → カレントのステージ（ステージを持たないスクリーンなら、そのスクリーン）の順", () => {
  const store = newStore()
  const at = () => keyTargetOf(store.state.getState(), store.catalog.core)
  const none = { menu: false, picker: false, dialog: false, center: false }
  expect(at()).toEqual({ stage: "s1", open: none, shown: undefined })
  store.actions.openDialog("s1", "@matomezu/base:settings-dialog", { tab: "book" })
  expect(at()).toEqual({ stage: "s1", open: { ...none, dialog: true }, shown: undefined })
  // ステージを持たないスクリーンで開いた右クリックのメニューは、ダイアログより先に、そのスクリーンに向ける
  store.actions.openContextMenu("c1", "@matomezu/base:library-entry-context", { entry: "n1" }, { x: 0, y: 0 })
  expect(at()).toEqual({ stage: "c1", open: { ...none, menu: true, dialog: true }, shown: undefined })
  store.actions.closeContextMenu()
  store.actions.closeDialog()
  store.actions.openPicker("s1", null)
  expect(at()).toEqual({ stage: "s1", open: { ...none, picker: true }, shown: undefined })
  // カレントスクリーンがステージを並べないスクリーンなら、そのスクリーン
  const bare = newStore({ bookScreen: NO_BOOK_SCREEN })
  expect(keyTargetOf(bare.state.getState(), bare.catalog.core)).toEqual({
    stage: "c1",
    open: { ...none, center: true },
    shown: undefined,
  })
})

test("押したキーの宛先のステージが開いたページのプレゼンテーションが名乗ったキーの範囲を、shown に返す", () => {
  const store = newStore()
  const { pageTypes } = store.catalog.core
  const presentation = pageTypes.get("@matomezu/drawing:drawing")?.presentation ?? ""
  const presentations = new Map([[presentation, { keyScope: "b:view" }]]) as never
  expect(keyTargetOf(store.state.getState(), { pageTypes, presentations }).shown).toBe("b:view")
})

test("押したキーは、当たった範囲のコマンドを行い、押せないコマンドなら外の範囲へは落とさない", () => {
  const store = newStore()
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 0, y: 0 } },
    { page: "p1" },
  )
  expect(store.actions.pressKey("Delete")).toBe(false)
  store.actions.select("s1", ["n1"])
  store.actions.command("s1", "@matomezu/paper:paper-edit", { item: "n1" })
  // ダイアログが開いている間は、ステージの Delete は効かない
  expect(store.actions.pressKey("Delete")).toBe(false)
  expect(store.actions.pressKey("Escape")).toBe(true)
  expect(store.state.getState().dialog).toBeNull()
  expect(store.actions.pressKey("Backspace")).toBe(true)
  expect(store.state.getState().books.b1).toMatchObject({ lineup: [{ items: [] }] })
})

test("利用者のキーの変更は利用者の設定の項目 @matomezu/base:keys に入れ、表に効く", () => {
  const store = newStore()
  const placed = store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 0, y: 0 } },
    { page: "p1" },
  )
  store.actions.select("s1", [placed.ok ? (placed.result as { item: string }).item : ""])
  const done = store.actions.perform("@matomezu/base:settings-set", {
    values: {
      "@matomezu/base:keys": {
        added: [{ key: "X", command: "@matomezu/paper:paper-delete", scope: "stage" }],
        removed: [
          { key: "Delete", command: "@matomezu/paper:paper-delete", scope: "stage" },
          { key: "Backspace", command: "@matomezu/paper:paper-delete", scope: "stage" },
        ],
      },
    },
  })
  expect(done.ok).toBe(true)
  expect(store.actions.pressKey("Delete")).toBe(false)
  expect(store.actions.pressKey("X")).toBe(true)
})

const thrown = (run: () => unknown) => {
  try {
    run()
  } catch (e) {
    return e instanceof Error && e.name === "MatomezuError" ? (e as MatomezuError).details.map(p => p.code) : e
  }
  return null
}

test("台帳アセンブルは、読めないキー・無いコマンド・追加プラグインがほかのコマンドに結んだ行・自分の無い範囲か土台に無い名前に置いた行・スクリーンから呼ぶコマンドの範囲に置いたステージで呼ぶコマンドを error にし、よその無い範囲に置いた行は W031 で使わない", () => {
  const own = defineCommand({ id: "k:own", title: "@matomezu/drawing:Drawing", run: () => {}, when: () => true })
  const screen = defineScreenCommand({
    id: "k:screen",
    title: "@matomezu/drawing:Drawing",
    run: () => {},
    when: () => true,
  })
  const plugin = (keys: unknown) => definePlugin({ id: "k", commands: [own, screen], keys: keys as never })
  const make = (keys: unknown) => () => createMatomezu({ plugins: BUILTIN, added: [plugin(keys)], partial: true })
  expect(thrown(make([{ id: "k:a", key: "Hyper+K", command: "k:own", scope: "stage" }]))).toEqual(["E022"])
  expect(thrown(make([{ id: "k:a", key: "K", command: "k:none", scope: "stage" }]))).toEqual(["E024"])
  expect(thrown(make([{ id: "k:a", key: "K", command: "@matomezu/paper:paper-delete", scope: "stage" }]))).toEqual([
    "E302",
  ])
  expect(thrown(make([{ id: "k:a", key: "K", command: "k:own", scope: "k:none" }]))).toEqual(["E071"])
  expect(thrown(make([{ id: "k:a", key: "K", command: "k:own", scope: "none" }]))).toEqual(["E071"])
  expect(thrown(make([{ id: "k:a", key: "K", command: "k:own", scope: "dialog" }]))).toEqual(["E073"])
  expect(thrown(make([{ id: "k:a", key: "K", command: "k:own", scope: "@matomezu/base:left-side-panel" }]))).toEqual([
    "E073",
  ])
  expect(thrown(make([{ id: "k:a", key: "K", command: "k:screen", scope: "dialog" }]))).toBeNull()
  expect(thrown(make([{ id: "k:a", key: "Delete", command: "k:own", scope: "stage" }]))).toBeNull()
  const elsewhere = make([{ id: "k:a", key: "K", command: "k:own", scope: "@z/other:panel" }])() as ReturnType<
    typeof createMatomezu
  >
  expect(elsewhere.catalog.store.keys.has("k:a")).toBe(false)
  expect(warningsOf(elsewhere.catalog).map(warningText)).toContain(
    "W031 k: key K in @z/other:panel for k:own: the key scope is not in the catalog (not used)",
  )
})

test("台帳アセンブルは、keyLabelFrom に無いコマンド（E097）・借り先もさらに借りるか自分を書いた物（E098）・追加プラグインがほかのプラグインのコマンドを書いた物（E333）を error にする", () => {
  const command = (id: string, keyLabelFrom?: string) =>
    defineCommand({
      id,
      title: "@matomezu/drawing:Drawing",
      run: () => {},
      when: () => true,
      ...(keyLabelFrom ? { keyLabelFrom: keyLabelFrom as never } : {}),
    })
  const make = (commands: ReturnType<typeof command>[]) => () =>
    createMatomezu({ plugins: BUILTIN, added: [definePlugin({ id: "k", commands: commands as never })], partial: true })
  expect(thrown(make([command("k:menu", "k:key"), command("k:key")]))).toBeNull()
  expect(thrown(make([command("k:menu", "k:none")]))).toEqual(["E097"])
  expect(thrown(make([command("k:menu", "k:mid"), command("k:mid", "k:key"), command("k:key")]))).toEqual(["E098"])
  expect(thrown(make([command("k:menu", "k:menu")]))).toEqual(["E098"])
  expect(thrown(make([command("k:menu", "@matomezu/paper:paper-paste-clipboard")]))).toEqual(["E333"])
})

test("スクリーンから呼ぶコマンドの範囲（dialog・menu・左サイドパネルなど）に置けるのはスクリーンから呼ぶコマンドだけ（型でも誤り）。プレゼンテーションはその範囲を名乗れない（E072）", () => {
  const kit = pluginKit("@matomezu/base", defineMessages({}))
  // @ts-expect-error stage-split はステージで呼ぶコマンド
  kit.defineKey({ id: "x", key: "K", command: "@matomezu/base:stage-split", scope: "dialog" })
  // @ts-expect-error 左サイドパネルの範囲もスクリーンから呼ぶコマンドの範囲
  kit.defineKey({ id: "y", key: "K", command: "@matomezu/base:stage-split", scope: "@matomezu/base:left-side-panel" })
  kit.defineKey({ id: "z", key: "K", command: "@matomezu/base:dialog-close", scope: "stage" })
  const plugin = definePlugin({
    id: "k",
    keyScopes: [{ id: "k:panel", title: "@matomezu/drawing:Drawing", commandsFrom: "screen" }],
    presentations: [{ id: "k:shown", keyScope: "k:panel" }],
  } as never)
  expect(thrown(() => createMatomezu({ plugins: BUILTIN, added: [plugin], partial: true }))).toEqual(["E072"])
})

test("追加プラグインの既定のキーバインドがビルトインの行に負けたら W008、id の順で先の追加プラグインの行に負けたら W021 の warning を残す（負けた行は効かない）", () => {
  const command = (id: string) =>
    defineCommand({ id, title: "@matomezu/drawing:Drawing", run: () => {}, when: () => true })
  // id を引数で作るので、頭の確かめの型は外して渡す（台帳アセンブルの確かめは実行時に通る）
  const plugin = (id: string, key: string) =>
    definePlugin({
      id,
      commands: [command(`${id}:own`)],
      keys: [{ id: `${id}:own-key`, key, command: `${id}:own`, scope: "stage" }],
    } as never)
  const instance = createMatomezu({
    plugins: BUILTIN,
    added: [plugin("a", "Delete"), plugin("b", "K"), plugin("c", "K"), plugin("d", "J")],
    partial: true,
  })
  expect(warningsOf(instance.catalog).map(warningText)).toEqual([
    "W008 a: key Delete in stage for a:own: a builtin plugin's key is there (not used)",
    "W021 c: key K in stage for c:own: added plugin b's key is there first (not used)",
  ])
})

test("既定のキーバインドは id で機能台帳に並び、同じ id は error。頭が自分のプラグインの id でない id も error", () => {
  const own = defineCommand({ id: "k:own", title: "@matomezu/drawing:Drawing", run: () => {}, when: () => true })
  const plugin = (keys: unknown) => definePlugin({ id: "k", commands: [own], keys: keys as never })
  const make = (keys: unknown) => () => createMatomezu({ plugins: BUILTIN, added: [plugin(keys)], partial: true })
  const one = { id: "k:a", key: "K", command: "k:own", scope: "stage" }
  expect(thrown(make([one, { ...one, key: "J" }]))).toEqual(["E001"])
  expect(() => make([{ ...one, id: "z:a" }])()).toThrow("E301")
  const instance = createMatomezu({ plugins: BUILTIN, added: [plugin([one])], partial: true })
  expect(instance.catalog.store.keys.get("k:a")?.binding).toEqual({ key: "K", command: "k:own", scope: "stage" })
  expect(instance.catalog.store.keys.get("@matomezu/paper:paper-delete-delete")?.binding.key).toBe("Delete")
})

test("キーの範囲は定義（KeyScopeDef）で機能台帳に並び、題名と呼ぶコマンドの種類を持つ。kit が id と題名に頭を付け、同じ id と呼ぶコマンドの種類の無い範囲は error。土台の範囲の題名は土台が持つ", () => {
  const kit = pluginKit("k", defineMessages({ Panel: { en: "Panel", ja: "パネル" } }))
  const scope = kit.defineKeyScope({ id: "panel", title: "Panel", commandsFrom: "stage" })
  expect(scope).toEqual({ id: "k:panel", title: "k:Panel", commandsFrom: "stage" })
  const make = (scopes: readonly unknown[]) => () =>
    createMatomezu({ plugins: BUILTIN, added: [kit.plugin({ keyScopes: scopes as never })], partial: true })
  const instance = make([scope])()
  expect(instance.catalog.store.keyScopes.get("k:panel")?.title).toBe("k:Panel")
  expect(instance.catalog.store.keyScopes.get("@matomezu/tree:tree")?.title).toBe("@matomezu/tree:Tree")
  expect(thrown(make([scope, scope]))).toEqual(["E001"])
  expect(thrown(make([{ id: "k:panel", title: "k:Panel" }]))).toEqual(["E074"])
  expect(Object.keys(BASE_KEY_SCOPES)).toEqual(["global", "stage", "dialog", "menu", "picker", "screen", "text"])
})

test("ステージを持たないスクリーンがカレントなら、キーはそのスクリーンに向く（ブックスクリーンが後ろにあっても）", () => {
  const store = newStore()
  const libraryOpen = () => store.state.getState().window.screens.some(s => s.def === "@matomezu/base:library-screen")
  store.actions.command("s1", "@matomezu/base:stage-split")
  expect(libraryOpen()).toBe(true)
  // 下に出した書庫のスクリーンがカレント。その中の Esc は、書庫のスクリーンを閉じる（参照エントリを置くために選んでいない間は、書庫の画面の範囲の Esc は使えず、書庫のスクリーンの範囲へ落ちる）
  expect(store.actions.pressKey("Escape", ["@matomezu/base:library", "@matomezu/base:library-screen"])).toBe(true)
  expect(libraryOpen()).toBe(false)
})

test("つなぎ直した常駐が別の版の間は、どのキーも効かない", () => {
  const store = newStore()
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 0, y: 0 } },
    { page: "p1" },
  )
  store.setStaleBuild({
    from: { version: "1.0.0", dataVersion: 7 },
    to: { version: "1.0.1", dataVersion: 7 },
    reason: "version",
    dropped: 0,
  })
  expect(store.actions.pressKey("Mod+Z")).toBe(false)
  expect(store.state.getState().books.b1).toMatchObject({ lineup: [{ items: [{ id: "n1" }] }] })
})

test("スクリーンから呼ぶコマンドの範囲のキーに置けるのは、スクリーンから呼ぶコマンドと onScreen を持つコマンドだけ（型を確かめるだけ）", () => {
  const typeOnly = (): KeyDef[] => [
    { id: "a", key: "Enter", command: "@matomezu/base:note-send", scope: "@matomezu/base:note-text" },
    // @ts-expect-error stage-split は onScreen を持たないので、スクリーンから呼ぶコマンドの範囲には置けない
    { id: "b", key: "Enter", command: "@matomezu/base:stage-split", scope: "@matomezu/base:note-text" },
  ]
  expect(typeOnly).toBeFunction()
})
