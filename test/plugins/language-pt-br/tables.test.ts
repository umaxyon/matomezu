// ポルトガル語（ブラジル）の言語パックの訳す先ごとの表は、鍵が重ならない（texts.ts と plugin.ts が重ねて 1 つにするので、重なると黙ってあとの表が勝つ）
import { expect, test } from "bun:test"
import { join } from "node:path"
import { PT_BR_CORE } from "../../../web/src/plugins/language-pt-br/core"
import { languageKeys } from "../../language-keys"

const DIR = join(import.meta.dir, "../../../web/src/plugins/language-pt-br")

test("訳す先ごとの表は、同じ鍵を持たない", async () => {
  const { seen, twice } = await languageKeys(DIR)
  expect(Object.keys(PT_BR_CORE).every(key => seen.get(key) === "core.ts")).toBe(true)
  expect(twice).toEqual([])
})
