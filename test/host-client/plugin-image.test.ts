import { expect, test } from "bun:test"
import { readPluginImage, stillImage } from "../../web/src/host-client/plugin-image"

test("ビルトインも追加プラグインも提供元の画像のバイト列だけを渡す", async () => {
  const png = await Bun.file("web/src/plugins/base/files/birds/inko/face.png").arrayBuffer()
  const seen: string[] = []
  for (const id of ["@matomezu/manual", "@demo/slides"]) {
    const blob = await readPluginImage(id, "face.png", async url => {
      seen.push(url)
      return new Response(png)
    })
    expect(blob?.type).toBe("image/png")
    expect(blob?.size).toBe(png.byteLength)
  }
  expect(seen).toEqual(["files/manual/face.png", "api/plugins/%40demo%2Fslides/files/face.png"])
  expect(stillImage(png, "face.jpg")).toBeUndefined()
  const bytes = new Uint8Array(png)
  bytes.set(new TextEncoder().encode("acTL"), 12)
  expect(stillImage(png, "face.png")).toBeUndefined()
})

test("SVG・動画・読めないファイルは画像として渡さない", async () => {
  const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>")
  expect(stillImage(svg.buffer, "x.png")).toBeUndefined()
  const animated = new TextEncoder().encode("RIFF\x0c\0\0\0WEBPANIM\0\0\0\0")
  expect(stillImage(animated.buffer, "x.webp")).toBeUndefined()
  expect(await readPluginImage("demo", "x.png", async () => new Response(null, { status: 404 }))).toBeUndefined()
  expect(
    await readPluginImage("demo", "../x.png", async () => {
      throw Error("外を読まない")
    }),
  ).toBeUndefined()
})
