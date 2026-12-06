// 右クリックのメニューの先頭の行（UI マッピングの leadMenu）: 追加プラグインが定義したメニューにも置き、ボタンから開くメニューには置かない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, render, screen, within } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../web/src/plugins/ui"
import { defineCommand } from "../../web/src/store/commands/def"
import { createMatomezu } from "../../web/src/store/create"
import { definePlugin } from "../../web/src/store/plugin"
import { defineWidget, placeAdded } from "../../web/src/ui/layout"
import { definePluginUi } from "../../web/src/ui/plugin"
import { MatomezuProvider } from "../../web/src/ui/store-context"
import { WindowRoot } from "../../web/src/ui/WindowRoot"
import { SAMPLE_BOOKS } from "../sample-books"
import { showFirstBook } from "../support"

afterEach(cleanup)

const hello = defineCommand({
  id: "w:hello",
  title: "@matomezu/drawing:Drawing" as never, // 文言は、ある物を借りる（図面）
  run: () => {},
  when: () => true,
  place: { contextMenus: ["w:menu", "w:button"] as never },
})
const added = definePluginUi(definePlugin({ id: "w", commands: [hello] }), {
  // メニューを開くウィジェット（開くメニューを書く）
  widgets: [
    defineWidget({
      id: "w:opener",
      slots: ["root"],
      place: "root",
      view: () => null,
      contextMenus: ["w:menu", "w:button", "w:empty"] as never,
    }),
  ],
  contextMenus: [
    { id: "w:menu" as never, title: "Menu" as never },
    { id: "w:button" as never, title: "Button menu" as never, kind: "button" },
    { id: "w:empty" as never, title: "Empty menu" as never }, // コマンドを置かないメニュー
  ],
})

function open(menu: string) {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [added],
    partial: true,
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: SAMPLE_BOOKS,
    lang: "ja",
  })
  showFirstBook(instance)
  render(
    <MatomezuProvider instance={instance} layout={placeAdded(DEFAULT_LAYOUT, instance.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  act(() => instance.actions.openContextMenu("s1", menu as never, undefined as never, { x: 10, y: 10 }))
  const shown = screen.queryByRole("menu")
  if (shown === null) return "閉じた"
  return {
    rows: within(shown)
      .getAllByRole("menuitem")
      .map(m => m.textContent),
    separators: within(shown).queryAllByRole("separator").length,
  }
}

test("追加プラグインが定義した右クリックのメニューにも、先頭に区切り線を挟んで右プレスメニューの行が出る", () => {
  expect(open("w:menu")).toEqual({ rows: ["右プレスメニューSpace", "図面"], separators: 1 })
})

test("ボタンから開くメニュー（kind が button）には、右プレスメニューの行を置かない", () => {
  expect(open("w:button")).toEqual({ rows: ["図面"], separators: 0 })
})

test("leadMenu の行のほかに出る行が無いメニューは、開かない", () => {
  expect(open("w:empty")).toBe("閉じた")
})
