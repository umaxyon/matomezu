// 中国語（簡体字）の言語パックの訳す先ごとの表は、鍵が重ならない（texts.ts と plugin.ts が重ねて 1 つにするので、重なると黙ってあとの表が勝つ）
import { expect, test } from "bun:test"
import { join } from "node:path"
import { LANGUAGE_ZH_CN_PLUGIN } from "../../../web/src/plugins/language-zh-cn"
import { ZH_CN_CORE } from "../../../web/src/plugins/language-zh-cn/core"
import { languageKeys } from "../../language-keys"

const DIR = join(import.meta.dir, "../../../web/src/plugins/language-zh-cn")

test("訳す先ごとの表は、同じ鍵を持たない", async () => {
  const { seen, twice } = await languageKeys(DIR)
  expect(Object.keys(ZH_CN_CORE).every(key => seen.get(key) === "core.ts")).toBe(true)
  expect(twice).toEqual([])
})

test("言語は BCP 47 の書き方の zh-CN で、言語パックの id の名前は小文字", () => {
  const [pack] = LANGUAGE_ZH_CN_PLUGIN.languages ?? []
  expect([pack?.lang, pack?.id]).toEqual(["zh-CN", "@matomezu/language-zh-cn:zh-cn"])
})
