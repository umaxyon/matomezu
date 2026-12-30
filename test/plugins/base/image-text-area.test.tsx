// 画像を添えられるテキストForm（ImageTextArea）: 画像だけの貼り付けで足し、文字もある貼り付けでは足さない。max 枚で［添付＋］を出さない。readOnly なら受けず、［添付＋］と × を出さない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ImageTextArea } from "../../../web/src/plugins/base/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { pasteImages, slowAssets } from "../../image-putting"

afterEach(cleanup)

const A = "a".repeat(64)
const B = "b".repeat(64)

function setup(images: readonly string[], readOnly = false) {
  // 置き場は、受けた画像に置いた順の id を返す
  let put = 0
  const assetsHost = {
    put: async (bytes: Blob) => ({
      ok: true as const,
      asset: String(++put).padStart(64, "0"),
      mime: bytes.type,
      width: 1,
      height: 1,
    }),
    url: (id: string) => `memory:${id}`,
  }
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, plugins: BUILTIN_UI, lang: "ja", assetsHost })
  const added: (readonly string[])[] = []
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <ImageTextArea
        aria-label="補足"
        images={images}
        max={3}
        readOnly={readOnly}
        onAdded={a => added.push(a)}
        onRemove={() => {}}
      />
    </MatomezuProvider>,
  )
  return { area: screen.getByRole("textbox", { name: "補足" }), added }
}

// 貼り付け: 画像のファイルと、あれば文字を載せたクリップボード
const paste = async (area: HTMLElement, text: string) => {
  const file = new File([new Uint8Array([1])], "shot.png", { type: "image/png" })
  await act(async () => {
    fireEvent.paste(area, {
      clipboardData: { getData: (k: string) => (k === "text/plain" ? text : ""), files: [file] },
    })
  })
}

test("画像だけを貼ると足し、文字もあれば足さない", async () => {
  const { area, added } = setup([])
  await paste(area, "表の右端")
  expect(added).toEqual([])
  await paste(area, "")
  expect(added).toEqual([["1".padStart(64, "0")]])
})

test("max 枚になると［添付＋］を出さない", () => {
  setup([A, B])
  expect(screen.queryByRole("button", { name: "添付＋" })).not.toBeNull()
  cleanup()
  setup([A, B, "c".repeat(64)])
  expect(screen.queryByRole("button", { name: "添付＋" })).toBeNull()
})

test("readOnly なら貼り付けを受けず、［添付＋］と × を出さない（縮めた絵は出す）", async () => {
  const { area, added } = setup([A], true)
  await paste(area, "")
  expect(added).toEqual([])
  expect(screen.queryByRole("button", { name: "添付＋" })).toBeNull()
  expect(screen.queryByRole("button", { name: /を外す/ })).toBeNull()
  expect(screen.getByRole("list", { name: "画像" }).querySelectorAll("li")).toHaveLength(1)
})

test("何枚かをまとめて置く途中で 1 枚を置き終えても、空きは増えない", async () => {
  const { assetsHost, finishOne, finishAll } = slowAssets()
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, plugins: BUILTIN_UI, lang: "ja", assetsHost })
  const added: string[] = []
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <ImageTextArea aria-label="補足" images={[]} max={3} onAdded={a => added.push(...a)} onRemove={() => {}} />
    </MatomezuProvider>,
  )
  const area = screen.getByRole("textbox", { name: "補足" })
  pasteImages(area, 3)
  await act(finishOne)
  pasteImages(area, 1)
  expect(screen.queryByText("画像は 3 枚までです")).not.toBeNull()
  await act(finishAll)
  expect(added).toHaveLength(3)
})
