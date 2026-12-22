// 画面区画の ref（anchor-table.ts の regionRef）を、ほかの ref と束ねて（joinRefs）付け外しする: 外した要素の画面区画は残らない
import { expect, test } from "bun:test"
import { newAnchors } from "../../../web/src/plugins/base/stand/anchor-table"
import { joinRefs } from "../../../web/src/plugins/base/utils/join-refs"

const names = (anchors: ReturnType<typeof newAnchors>) => anchors.regions().map(r => r.name)

test("束ねた ref を外すと、片付けの関数を返す ref はそれで、返さない ref は null で外す", () => {
  const anchors = newAnchors()
  const plain: (string | null)[] = []
  const el = document.createElement("div")
  const leave = joinRefs<HTMLElement>(anchors.regionRef("list"), at => {
    plain.push(at === null ? null : at.tagName)
  })(el)
  expect([names(anchors), plain]).toEqual([["list"], ["DIV"]])
  leave()
  expect([names(anchors), plain]).toEqual([[], ["DIV", null]])
})

test("片付けの関数を使わずに null で呼んでも、その ref を付けた画面区画を全部外す（ほかの名前の画面区画は残す）", () => {
  const anchors = newAnchors()
  const list = anchors.regionRef("list")
  list(document.createElement("div"))
  list(document.createElement("div"))
  anchors.regionRef("tree")(document.createElement("div"))
  expect(names(anchors)).toEqual(["list", "list", "tree"])
  list(null)
  expect(names(anchors)).toEqual(["tree"])
})
