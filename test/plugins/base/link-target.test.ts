// 描いた文書のリンクの行き先（base/utils/link-target.ts）
import { expect, test } from "bun:test"
import { linkTarget } from "../../../web/src/plugins/base/utils/link-target"

test("行き先: # はフラグメントの %xx を戻し、http・https・mailto だけを開く", () => {
  expect(linkTarget("#%E8%A6%8B")).toEqual({ kind: "fragment", fragment: "見" })
  expect(linkTarget("#%E8")).toEqual({ kind: "fragment", fragment: "%E8" })
  expect(linkTarget("HTTPS://x.test")).toEqual({ kind: "open", url: "HTTPS://x.test" })
  expect(linkTarget("data:text/html,x")).toEqual({ kind: "none" })
  expect(linkTarget("")).toEqual({ kind: "none" })
})
