// 見回りの結果の表
import { expect, test } from "bun:test"
import type { Found } from "../../eval/environments/updates/check"
import { pageOf } from "../../eval/environments/updates/page"

const found = (over: Partial<Found> = {}): Found => ({
  id: "grok-desktop-mac",
  ai: "Grok",
  ui: "desktop",
  os: "mac",
  version: "2.0",
  state: "ok",
  namesMark: "a",
  since: "2027-01-10T00:00:00Z",
  ...over,
})
const cellsOf = (list: Found[], checked = {}) =>
  [
    ...pageOf({ at: "2027-01-09T20:00:00Z", commit: "c", found: list }, checked).matchAll(
      /<td class="(.)">(.*?)<\/td>/g,
    ),
  ].map(m => `${m[1]} ${m[2]}`)

test("Windows・WSL・Mac の順に、見に行かない所は対象外で並ぶ", () => {
  expect(cellsOf([found()])).toEqual([
    "s 対象外",
    "s 対象外",
    "s 対象外",
    "s 対象外",
    "s 対象外",
    "b 2.0<br>人: 記録なし",
  ])
})

test("人が今の版を確かめた物だけ緑になる", () => {
  expect(cellsOf([found()], { "grok-desktop-mac": "2.0" }).at(-1)).toBe("g 2.0<br>人: 2.0")
  expect(cellsOf([found()], { "grok-desktop-mac": "1.9" }).at(-1)).toBe("b 2.0<br>人: 1.9")
})

test("名前が消えた物は、人が確かめた版でも赤になる", () => {
  const gone = found({ state: "missing", missing: ["<a>"] })
  expect(cellsOf([gone], { "grok-desktop-mac": "2.0" }).at(-1)).toBe("r 2.0<br>無くなった名前: &#60;a&#62;<br>人: 2.0")
})

test("先行版は表に出さず、日付は日本の日にする", () => {
  const html = pageOf(
    { at: "2027-01-09T20:00:00Z", commit: "c", found: [found(), found({ ahead: true, version: "3.0" })] },
    {},
  )
  expect(html).toContain("2027-01-10 の結果")
  expect(html).not.toContain("3.0")
})
