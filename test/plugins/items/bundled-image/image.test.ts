import { expect, test } from "bun:test"
import { IMAGE, PICTURE } from "../../../../web/src/plugins/items/bundled-image"

test("画像の列挙は静止画のファイル名だけを受ける", () => {
  for (const file of ["photo.png", "slide-1.jpg", "intro_2.jpeg", "cover.webp"])
    expect(IMAGE.value.safeParse({ file }).success).toBe(true)
  for (const file of [
    "https://example.org/x.png",
    "data:image/png;base64,a",
    "../x.png",
    "/x.png",
    "a/b.png",
    "a.svg",
    "a.gif",
    "a.png?x",
    "a".repeat(64),
  ])
    expect(IMAGE.value.safeParse({ file }).success).toBe(false)
})

test("プラグインがない間も画像の id・切り抜き・倍率を保ち、ページの参照は持たない", () => {
  const props = { image: "demo:photo", area: { x: 2, y: 4, w: 400, h: 200 }, scale: 0.5, line: "none" }
  expect(PICTURE.props.parse(props)).toEqual(props)
  expect(PICTURE.props.safeParse({ ...props, page: "another" }).success).toBe(false)
})
