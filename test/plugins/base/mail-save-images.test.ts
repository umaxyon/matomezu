// 届いた郵便の画像を保存するときに作るページ: 画像の種類を受けるプレゼンテーションを選び、その形でページを作る。名前は郵便の題のまま（拡張子のように「.」から後ろを落とさない）
import { expect, test } from "bun:test"
import type { PageFromFileDef } from "../../../web/src/plugins/base/assets/page-from-file"
import { savedPage } from "../../../web/src/plugins/base/mail/SaveImages"

const makerFor = (type: string, mime: string): PageFromFileDef => ({
  type,
  into: "folder",
  accepts: m => m === mime,
  refusal: () => "x" as never,
  same: () => false,
  page: (name, asset) => ({ title: name, orientation: "portrait", fields: { asset: asset.asset, made: type } }),
})
const PNG = makerFor("png-page", "image/png")
const SVG = makerFor("svg-page", "image/svg+xml")
const makerOf = (mime: string) => [PNG, SVG].find(m => m.accepts(mime))
const put = (mime: string) => ({ ok: true as const, asset: "a".repeat(64), mime, width: 2, height: 1 })

test("画像の種類を受けるプレゼンテーションの形で作り、名前は題のまま", () => {
  expect(savedPage(makerOf, put("image/svg+xml"), "報告 v1.2")).toMatchObject({
    maker: { type: "svg-page" },
    page: { title: "報告 v1.2", fields: { made: "svg-page" } },
  })
  expect(savedPage(makerOf, put("image/png"), "報告")?.maker.type).toBe("png-page")
})

test("受けるプレゼンテーションの無い種類なら作らない", () => {
  expect(savedPage(makerOf, put("text/plain"), "報告")).toBeUndefined()
})
