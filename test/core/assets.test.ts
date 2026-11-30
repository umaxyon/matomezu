// アセットを指す物を数える（常駐が、起動のときに指されないアセットを消すのに使う）: ページのタイプと利用者の設定の項目の assetsOf が答える

import { expect, test } from "bun:test"
import { assetsInUse } from "../../web/src/core/assets"
import { NO_SETTINGS } from "../../web/src/core/settings"
import { AVATAR } from "../../web/src/plugins/base/settings"
import { IMAGE } from "../../web/src/plugins/page-types/image/image"
import { CORE_CATALOG } from "../support"

const ON_PAGE = "a".repeat(64)
const AS_AVATAR = "b".repeat(64)
const page = { id: "p1", type: IMAGE.id, title: "", asset: ON_PAGE, width: 4, height: 4 }

test("ページが指すアセットと、利用者の設定の値が指すアセット（システムアセット）を数える", () => {
  expect(assetsInUse(CORE_CATALOG, [page], { [AVATAR.id]: AS_AVATAR })).toEqual({
    ids: [ON_PAGE, AS_AVATAR],
    sure: true,
  })
  expect(assetsInUse(CORE_CATALOG, [page], NO_SETTINGS)).toEqual({ ids: [ON_PAGE], sure: true })
})

test("答えられない値（項目の assetsOf が投げた）があれば、数えきれていない（常駐は消さない）", () => {
  const throwing = {
    ...AVATAR,
    assetsOf: () => {
      throw new Error("broken")
    },
  }
  const catalog = { ...CORE_CATALOG, userSettings: new Map([[AVATAR.id, throwing]]) }
  expect(assetsInUse(catalog, [], { [AVATAR.id]: AS_AVATAR }).sure).toBe(false)
})

test("アセットの id の形でない値と、機能台帳に無い項目の値は数えない（消すのは止めない）", () => {
  expect(assetsInUse(CORE_CATALOG, [], { [AVATAR.id]: 3, "@ex/gone:picture": AS_AVATAR })).toEqual({
    ids: [],
    sure: true,
  })
})
