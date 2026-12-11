// 絵文字を描く部品（base の EmojiText）と、絵文字セットの絵の置き場・プラグインが配るファイルの URL
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import type { ReactNode } from "react"
import { NO_PLUGIN_FILE_URL } from "../../../web/src/core/assets"
import { pluginFileUrl } from "../../../web/src/host-client/plugin-files"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { EmojiText } from "../../../web/src/plugins/base/text/EmojiText"
import { EMOJI_SET_NOTO, emojiPlaceOf, NOTO_PLACE } from "../../../web/src/plugins/base/text/emoji-set"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { StoreOptions } from "../../../web/src/store/options"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(cleanup)

const inStore = (node: ReactNode, extra: Pick<StoreOptions, "pluginFilesHost"> = {}) => {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: [],
    lang: "ja",
    plugins: BUILTIN_UI,
    ...extra,
  })
  return (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      {node}
    </MatomezuProvider>
  )
}

const TEXT = "発表 🎉 と 👨‍👩‍👧 1️⃣ 12#"

test("絵で描く字だけを 1em の箱に入れ、字はそのまま残す（写す・探すと元の文字列）", () => {
  const { container } = render(inStore(<EmojiText text={TEXT} />, { pluginFilesHost: { url: pluginFileUrl } }))
  expect(container.textContent).toBe(TEXT)
  expect([...container.querySelectorAll("span")].map(s => s.textContent)).toEqual(["🎉", "👨‍👩‍👧", "1️⃣"])
})

test("絵文字の無い文字列は、箱を作らない", () => {
  const { container } = render(inStore(<EmojiText text="見積 2026 #3 (c)" />))
  expect(container.innerHTML).toBe("見積 2026 #3 (c)")
})

test("ホストの無い窓では、絵を描かずに字を見せる", () => {
  const { container } = render(inStore(<EmojiText text="🎉" />))
  const box = container.querySelector("span")
  expect(box?.textContent).toBe("🎉")
  expect(box?.style.backgroundImage).toBe("")
})

test("ビルトインプラグインのファイルは files/<名前>/ に、追加プラグインのファイルは常駐の口に。id の形でない物と外を指す道は配れない", () => {
  expect(pluginFileUrl("@matomezu/base", "emoji/noto/emoji_u1f389.svg")).toBe("files/base/emoji/noto/emoji_u1f389.svg")
  expect(pluginFileUrl("@someone/x", "set/a b.svg")).toBe("api/plugins/%40someone%2Fx/files/set/a%20b.svg")
  expect(pluginFileUrl("plain", "a.svg")).toBe("api/plugins/plain/files/a.svg")
  expect(pluginFileUrl("@someone/x", "../secret")).toBe(NO_PLUGIN_FILE_URL)
  expect(pluginFileUrl("Not An Id", "a.svg")).toBe(NO_PLUGIN_FILE_URL)
  expect(pluginFileUrl("@matomezu/Bad", "a.svg")).toBe(NO_PLUGIN_FILE_URL)
  expect(pluginFileUrl("@matomezu/base", "../secret")).toBe(NO_PLUGIN_FILE_URL)
  expect(pluginFileUrl("@matomezu/base", "/abs")).toBe(NO_PLUGIN_FILE_URL)
})

test("絵文字セットの値は、足したプラグインとその中の置き場。機能台帳に無い値は Noto", () => {
  const catalog = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, books: [], lang: "ja", plugins: BUILTIN_UI })
    .catalog.core
  expect(emojiPlaceOf(catalog, EMOJI_SET_NOTO.id)).toEqual({ plugin: "@matomezu/base", dir: "emoji/noto" })
  expect(emojiPlaceOf(catalog, "@someone/gone:emoji-set-x")).toEqual(NOTO_PLACE)
  expect(emojiPlaceOf(catalog, undefined)).toEqual(NOTO_PLACE)
})
