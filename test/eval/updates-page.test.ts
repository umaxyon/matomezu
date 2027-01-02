// 見回りの結果の表
import { expect, test } from "bun:test"
import type { Found } from "../../eval/environments/updates/check"
import { pageOf, versionIn } from "../../eval/environments/updates/page"
import type { Runs } from "../../eval/environments/updates/runs"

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
const cellsOf = (list: Found[], checked = {}, runs: Runs = {}) =>
  [
    ...pageOf({ at: "2027-01-09T20:00:00Z", commit: "c", found: list }, checked, runs).matchAll(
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
    {},
  )
  expect(html).toContain("2027-01-10 の結果")
  expect(html).not.toContain("3.0")
})

test("今の版の通しは、全部合格なら緑、落ちた段があれば赤になる。前の版の通しは色を変えない", () => {
  const cell = (version: string, failed: Runs[string]["failed"], over: Partial<Found> = {}) =>
    cellsOf(
      [found({ version: "v2.0", ...over })],
      {},
      { "grok-desktop-mac": { version, failed, at: "", commit: "c" } },
    ).at(-1)
  expect(cell("2.0", [])).toBe("g v2.0<br>通し: 全部合格<br>人: 記録なし")
  expect(cell("2.0", ["clear", "reopen"])).toBe(
    "r v2.0<br>通し: 「クリアのあと」「開き直しのあと」が不合格<br>人: 記録なし",
  )
  expect(cell("1.9", ["clear"])).toBe("b v2.0<br>通し: 1.9 で「クリアのあと」が不合格<br>人: 記録なし")
  const known = cellsOf(
    [found({ version: "v2.0" })],
    {},
    { "grok-desktop-mac": { version: "2.0", failed: [], unsupported: ["clear"], at: "", commit: "c" } },
  ).at(-1)
  expect(known).toBe("g v2.0<br>通し: ほかは合格、「クリアのあと」は未対応<br>人: 記録なし")
  expect(cell("2.0", [], { state: "missing", missing: ["a"] })).toStartWith("r ")
})

test("製品の書く版の 1 行から、見回りの版と比べる版を取り出す", () => {
  const lines = {
    "2.1.358 (Claude Code)": "2.1.358",
    "codex-cli 0.180.0": "0.180.0",
    "opencode v2.6.7": "2.6.7",
    "grok 2.0.31 (6601fc1d2a9d, public 1.0.122) [unified]": "1.0.122",
    "Muse Code 1.5.5 (1.5.5-R11585.1)": "1.5.5-R11585.1",
    "26.1218.51550": "26.1218.51550",
  }
  for (const [line, version] of Object.entries(lines)) expect(versionIn(line)).toBe(version)
})
