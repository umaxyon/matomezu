// 止まった鳥の絵（base の BirdStill）: 止まった絵 still.json があればその線と面を描き、読めないか形が合わなければ、歩く絵のシートの同じ向きのコマを描く
import { afterEach, expect, test } from "bun:test"
import { cleanup, render, waitFor } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { BirdStill } from "../../../web/src/plugins/base/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

// 絵の読み込みを、いつも済んだことにする（happy-dom は絵を読まない）
const decode = HTMLImageElement.prototype.decode
HTMLImageElement.prototype.decode = () => Promise.resolve()
afterEach(cleanup)
afterEach(() => {
  HTMLImageElement.prototype.decode = decode
})

const still = { outline: "M0 0C9 0 9 9 0 9Z", faces: [{ d: "M1 1C8 1 8 8 1 8Z", fill: "#112233" }] }
const shown = (read: () => Promise<unknown>) => {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: [...BUILTIN_UI],
    pluginFilesHost: { url: (_plugin, path) => `files/${path}`, read },
  })
  return render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <BirdStill bird="@matomezu/base:bird-kind-inko" facing="left" size={{ w: 69, h: 52 }} />
    </MatomezuProvider>,
  ).container
}

test("止まった絵があれば線と面を描き、読めないか形が合わなければシートの左向きのコマ（2 段目の 2 つ目）を描く", async () => {
  HTMLImageElement.prototype.decode = () => Promise.resolve()
  const stills = Promise.resolve({ front: still, left: still, right: still })
  const drawn = shown(() => stills)
  await waitFor(() => expect(drawn.querySelector('path[fill="#112233"]')).not.toBeNull())
  expect(drawn.querySelector("image")).toBeNull()

  const failed = Promise.reject(new Error("gone"))
  const odd = Promise.resolve({ front: {} })
  for (const read of [() => failed, () => odd]) {
    const sheet = shown(read)
    await waitFor(() => expect(sheet.querySelector("image")).not.toBeNull())
    const image = sheet.querySelector("image")!
    expect([image.getAttribute("x"), image.getAttribute("y"), image.getAttribute("width")]).toEqual([
      "-451",
      "-451",
      "1800",
    ])
  }
})
