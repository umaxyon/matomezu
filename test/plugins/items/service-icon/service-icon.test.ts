// サービスアイコン: ピクトは縦横の比を保ち、キャプションは選んだ絵の呼び名が入って、書き換えた字は残る
import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { NOT_SET } from "../../../../web/src/core/def/setting"
import { type PlacedShape, shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import { placedSize, SERVICE_ICON, serviceIconOf } from "../../../../web/src/plugins/base"
import { foundServiceIcons, serviceIconsOf } from "../../../../web/src/plugins/base/service-icon/service-icon"
import { captionOnPick, sideFrom } from "../../../../web/src/plugins/items/service-icon/service-icon"
import { placingShape } from "../../../../web/src/plugins/paper/placing/place-target"
import { figureStretched } from "../../../../web/src/plugins/paper/placing/shown"
import { CORE_CATALOG, sizedStore } from "../../../support"

const SHAPE = "@matomezu/service-icon:shape-service-icon"
const EC2 = "@matomezu/aws-icons:ec2"
const LAMBDA = "@matomezu/aws-icons:lambda"
const icons = serviceIconsOf(CORE_CATALOG)
const iconOf = (id: string) => icons.find(i => i.id === id)!

type Store = ReturnType<typeof sizedStore>
const at = (store: Store) => shapesOf(pagesOf(store.state.getState().books.b1 as Book)[0]!).find(i => i.item === SHAPE)!
const place = (store: Store, props: Record<string, unknown>) =>
  store.actions.perform("@matomezu/paper:item-place", { item: SHAPE, at: { x: 100, y: 100 }, props }, { page: "p1" })

test("ピクトの幅か高さだけを変えても正方形のままで、大きく動いたほうに合わせる", () => {
  const store = sizedStore()
  expect(place(store, { icon: EC2, caption: "Web" }).ok).toBe(true)
  const before = placedSize(CORE_CATALOG, at(store)) as { h: number }
  const resize = (size: object) =>
    store.actions.perform("@matomezu/paper:item-resize", { item: at(store).id, ...size } as never, { page: "p1" })
  expect(resize({ figureW: 100 }).ok).toBe(true)
  expect(at(store).props).toMatchObject({ side: 100 })
  expect((placedSize(CORE_CATALOG, at(store)) as { h: number }).h).toBe(before.h + 36)
  expect(resize({ figureH: 40 }).ok).toBe(true)
  expect(at(store).props).toMatchObject({ side: 40 })
  expect(sideFrom(64, { w: 1, h: 60 })).toBe(16)
})

test("比を保ってピクトの角を引いても、正方形のまま、引いた分だけ変わる", () => {
  const store = sizedStore()
  expect(place(store, { icon: EC2, caption: "Web" }).ok).toBe(true)
  const was = at(store) as PlacedShape & { props: { side: number } }
  const pulled = figureStretched(CORE_CATALOG, was, { x: "right", y: "bottom", figure: true }, { x: 0, y: 30 }, true)
  expect(pulled.props).toMatchObject({ side: was.props.side + 30 })
})

test("絵を選ぶ前でも、置く道具は置き先を試す形を持つ（追加のダイアログを開ける）", () => {
  const size = placedSize(CORE_CATALOG, placingShape(CORE_CATALOG, SHAPE)!)
  expect(size).toEqual({ w: 72, h: 72 })
})

test("機能台帳に無い絵の id は置けない", () => {
  expect(place(sizedStore(), { icon: "@matomezu/aws-icons:none" }).ok).toBe(false)
})

test("絵を選ぶと呼び名がキャプションに入り、絵を替えると、書き換えた字だけが残る", () => {
  const [ec2, lambda] = [iconOf(EC2), iconOf(LAMBDA)]
  expect(captionOnPick("", serviceIconOf(CORE_CATALOG, "none"), ec2)).toBe("EC2")
  expect(captionOnPick("EC2", ec2, lambda)).toBe("Lambda")
  expect(captionOnPick("受付サーバー", ec2, lambda)).toBe("受付サーバー")
  expect(captionOnPick("", ec2, lambda)).toBe("")
})

test("呼び名と正式な名前で探せ、大文字と小文字を分けず、どの語も入る物だけが分類ごとに出る", () => {
  const names = (search: string) => foundServiceIcons(icons, search).flatMap(s => s.icons.map(i => i.name))
  expect(names("lambda")).toEqual(["Lambda"])
  expect(names("simple STORAGE")).toEqual(["S3"])
  expect(names("該当なし")).toEqual([])
  expect(names("")).toHaveLength(icons.length)
})

test("絵のファイルは files/ の直下の静止画の名前だけを受ける", () => {
  const data = { name: "X", fullName: "X", group: "compute" }
  expect(SERVICE_ICON.value.safeParse({ ...data, file: "x.png" }).success).toBe(true)
  for (const file of ["https://example.org/x.png", "../x.png", "a/x.png", "x.svg"])
    expect(SERVICE_ICON.value.safeParse({ ...data, file }).success).toBe(false)
})

test("絵に背景色がないときと、暗い紙でも同じ色のとき、色が切り替わるとき", () => {
  expect(iconOf(EC2)).toMatchObject({ background: NOT_SET, darkBackground: NOT_SET })
  expect(iconOf("@matomezu/aws-icons:vpc")).toMatchObject({ background: "#8c4fff", darkBackground: "#8c4fff" })
  expect(iconOf("@matomezu/aws-icons:aws-cloud")).toMatchObject({ background: "#242f3e", darkBackground: "#ffffff" })
})
