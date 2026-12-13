// アセットを指す物を数える（常駐が、起動のときに指されないアセットを消すのに使う）: ページのタイプと利用者の設定の項目とレコードの種類の assetsOf が答える

import { expect, test } from "bun:test"
import { annotationAssets, assetsInUse, pageAssets, recordAssets, settingAssets } from "../../web/src/core/assets"
import { NO_SETTINGS } from "../../web/src/core/settings"
import { NOTE } from "../../web/src/plugins/base/note"
import { AVATAR } from "../../web/src/plugins/base/settings"
import { PAIRED_HOST } from "../../web/src/plugins/network"
import { IMAGE } from "../../web/src/plugins/page-types/image/image"
import { CORE_CATALOG } from "../support"

const ON_PAGE = "a".repeat(64)
const AS_AVATAR = "b".repeat(64)
const page = { id: "p1", type: IMAGE.id, title: "", asset: ON_PAGE, width: 4, height: 4 }

test("ページが指すアセットと、利用者の設定の値が指すアセット（システムアセット）を数える", () => {
  expect(assetsInUse(CORE_CATALOG, [page], { [AVATAR.id]: AS_AVATAR }, {}, [])).toEqual({
    ids: [ON_PAGE, AS_AVATAR],
    sure: true,
  })
  expect(assetsInUse(CORE_CATALOG, [page], NO_SETTINGS, {}, [])).toEqual({ ids: [ON_PAGE], sure: true })
})

test("答えられない値（項目の assetsOf が投げた）があれば、数えきれていない（常駐は消さない）", () => {
  const throwing = {
    ...AVATAR,
    assetsOf: () => {
      throw new Error("broken")
    },
  }
  const catalog = { ...CORE_CATALOG, userSettings: new Map([[AVATAR.id, throwing]]) }
  expect(assetsInUse(catalog, [], { [AVATAR.id]: AS_AVATAR }, {}, []).sure).toBe(false)
})

test("アセットの id の形でない値と、機能台帳に無い項目の値は数えない（消すのは止めない）", () => {
  expect(assetsInUse(CORE_CATALOG, [], { [AVATAR.id]: 3, "@ex/gone:picture": AS_AVATAR }, {}, [])).toEqual({
    ids: [],
    sure: true,
  })
})

test("レコードが指すアセット（ペアリングしたホストのアバター）も数える。指さないレコードは数えない", () => {
  const ON_RECORD = "c".repeat(64)
  const records = { [PAIRED_HOST.id]: { h1: { id: "h1", avatar: ON_RECORD }, h2: { id: "h2" } } }
  expect(assetsInUse(CORE_CATALOG, [], NO_SETTINGS, records, [])).toEqual({ ids: [ON_RECORD], sure: true })
})

test("機能台帳に無い種類（外したプラグインの物）のレコードがあれば、数えきれていない。レコードの無い種類は止めない", () => {
  const gone = { "@ex/gone:thing": { t1: { id: "t1", avatar: AS_AVATAR } } }
  expect(assetsInUse(CORE_CATALOG, [], NO_SETTINGS, gone, []).sure).toBe(false)
  expect(assetsInUse(CORE_CATALOG, [], NO_SETTINGS, { "@ex/gone:thing": {} }, []).sure).toBe(true)
})

test("答えられないレコード（種類の assetsOf が投げた）があれば、数えきれていない", () => {
  const throwing = {
    ...PAIRED_HOST,
    assetsOf: () => {
      throw new Error("broken")
    },
  }
  const catalog = { ...CORE_CATALOG, subjects: new Map([[PAIRED_HOST.id, throwing]]) }
  expect(assetsInUse(catalog, [], NO_SETTINGS, { [PAIRED_HOST.id]: { h1: { id: "h1" } } }, []).sure).toBe(false)
})

test("アノテーションが指すアセット（伝言の画像）も数える。種類が機能台帳に無いか形が読めない物があれば、数えきれていない", () => {
  const ON_NOTE = "d".repeat(64)
  const note = (props: object) => ({ id: "n1", annotation: NOTE.id, anchors: ["x"], props })
  const base = { workroom: "w1", text: "見て", bubble: true, addedAt: "2026-12-06T00:00:00.000Z", removeOnRead: true }
  expect(
    assetsInUse(CORE_CATALOG, [], NO_SETTINGS, {}, [[note({ ...base, images: [ON_NOTE] })], [note(base)]]),
  ).toEqual({
    ids: [ON_NOTE],
    sure: true,
  })
  const gone = { id: "g1", annotation: "@ex/gone:pin", anchors: ["x"], props: {} }
  expect(assetsInUse(CORE_CATALOG, [], NO_SETTINGS, {}, [[gone]]).sure).toBe(false)
  expect(assetsInUse(CORE_CATALOG, [], NO_SETTINGS, {}, [[note({ ...base, images: ["bad"] })]]).sure).toBe(false)
})

test("1 件ずつの答え: ページ・利用者の設定の値・レコード・アノテーションの並び。定義が無い・並びでないなら答えられない", () => {
  const ON_RECORD = "c".repeat(64)
  expect(pageAssets(CORE_CATALOG, page)).toEqual({ ids: [ON_PAGE], sure: true })
  expect(pageAssets(CORE_CATALOG, { id: "x", type: "@ex/gone:page" })).toEqual({ ids: [], sure: false })
  expect(settingAssets(CORE_CATALOG, AVATAR.id, AS_AVATAR)).toEqual({ ids: [AS_AVATAR], sure: true })
  expect(settingAssets(CORE_CATALOG, "@ex/gone:picture", AS_AVATAR)).toEqual({ ids: [], sure: true })
  expect(recordAssets(CORE_CATALOG, PAIRED_HOST.id, { id: "h1", avatar: ON_RECORD })).toEqual({
    ids: [ON_RECORD],
    sure: true,
  })
  expect(recordAssets(CORE_CATALOG, "@ex/gone:thing", { id: "t1" })).toEqual({ ids: [], sure: false })
  expect(annotationAssets(CORE_CATALOG, [])).toEqual({ ids: [], sure: true })
  expect(annotationAssets(CORE_CATALOG, "not a list")).toEqual({ ids: [], sure: false })
})
