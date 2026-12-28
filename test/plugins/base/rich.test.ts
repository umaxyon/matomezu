// 文字の装飾（base の text/rich.ts・edit.ts・text-colors.ts・RichText.tsx）

import { expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { pagesOf } from "../../../web/src/core/book"
import { restoreSettings, userSetting } from "../../../web/src/core/settings"
import { TEXT_LOOK, wrap } from "../../../web/src/plugins/base"
import {
  charsOf,
  type Decoration,
  insertChars,
  restyle,
  styleAt,
  styled,
  textOf,
} from "../../../web/src/plugins/base/text/edit"
import { MARKER_BACKGROUND, MARKER_COLOR, markerColorOf, markerVars } from "../../../web/src/plugins/base/text/marker"
import { RichText } from "../../../web/src/plugins/base/text/RichText"
import {
  clampRich,
  headWidth,
  joinedRich,
  PLAIN_HEAD,
  parseRich,
  plainOf,
  plainText,
  type RichLine,
  richEdits,
  richWidth,
  stringifyRich,
  textColorRef,
  wrapRich,
} from "../../../web/src/plugins/base/text/rich"
import {
  type TextColorValues as TextColors,
  textColorsOf,
  textColorVarName,
  textColorVars,
  withTextColor,
} from "../../../web/src/plugins/base/text/text-colors"
import { drawingPage } from "../../lineup"
import { CORE_CATALOG, newStore } from "../../support"

const W = "@matomezu/base:warn"

test("**太字** と {色:文字} を区切りに分ける。base の色は名前だけで書け、ほかのプラグインの色は id で書く", () => {
  expect(parseRich("a**b**c", "rich").map(l => l.runs)).toEqual([
    [
      { text: "a", bold: false, marker: false, color: null },
      { text: "b", bold: true, marker: false, color: null },
      { text: "c", bold: false, marker: false, color: null },
    ],
  ])
  expect(parseRich("{warn:注意}と{@ex/p:mark:印}", "rich").map(l => l.runs)).toEqual([
    [
      { text: "注意", bold: false, marker: false, color: W },
      { text: "と", bold: false, marker: false, color: null },
      { text: "印", bold: false, marker: false, color: "@ex/p:mark" },
    ],
  ])
  // 太字と色は重ねられる
  expect(parseRich("{warn:**強い**注意}", "rich")[0]?.runs).toEqual([
    { text: "強い", bold: true, marker: false, color: W },
    { text: "注意", bold: false, marker: false, color: W },
  ])
})

test("対にならない記号はただの文字。色の中の色・改行をまたぐ記号も対にしない", () => {
  expect(parseRich("**a", "rich").map(plainOf)).toEqual(["**a"])
  expect(parseRich("a**b**c**", "rich").map(plainOf)).toEqual(["abc**"])
  expect(parseRich("{warn:a", "rich").map(plainOf)).toEqual(["{warn:a"])
  expect(parseRich('{"a":1} }', "rich").map(plainOf)).toEqual(['{"a":1} }'])
  expect(parseRich("{warn:{info:a}b}", "rich").map(plainOf)).toEqual(["{info:ab}"])
  expect(parseRich("**a\nb**", "rich").map(plainOf)).toEqual(["**a", "b**"])
})

test("機能台帳に無い色の {名前:文字} は、記号を外して字だけを描き、色を付けない（ページに置く色の CSS 変数が無く、継いだ色になる）", () => {
  const line = parseRich("a{nope:字}b", "rich")[0]
  const unknown = "@matomezu/base:nope"
  expect(line?.runs.map(r => r.text).join("")).toBe("a字b")
  expect(renderToStaticMarkup(createElement(RichText, { line: line as RichLine }))).toBe(
    `a<span style="color:var(${textColorVarName(unknown)}, inherit)">字</span>b`,
  )
  const vars = Object.keys(textColorVars(textColorsOf(CORE_CATALOG, drawingPage("p1"))))
  expect(vars).not.toContain(textColorVarName(unknown))
  expect(vars).toContain(textColorVarName(W))
})

test("装飾の無い本文は、wrap と同じ位置で折り返す。太字は太字の幅で測り、… も付く", () => {
  const text = "あいうえおかきくけこ abc def ghi\n次の段落"
  expect(wrapRich(text, 80, TEXT_LOOK.body, "rich").map(plainOf)).toEqual(wrap(text, 80, TEXT_LOOK.body))
  const plain = wrapRich("W".repeat(20), 100, TEXT_LOOK.body, "rich").length
  expect(wrapRich(`**${"W".repeat(20)}**`, 100, TEXT_LOOK.body, "rich").length).toBeGreaterThanOrEqual(plain)
  const lines = wrapRich("{warn:あいうえおかきくけこさしすせそ}", 40, TEXT_LOOK.body, "rich")
  const two = clampRich(lines, 2, 40, TEXT_LOOK.body)
  expect(two).toHaveLength(2)
  expect(plainOf(two[1]!)).toMatch(/…$/)
  expect(two[1]!.runs.at(-1)!.color).toBe(W)
})

test("選んだ範囲に太字・色を付け、もう付いていれば外す。違う色なら替える。位置は記号を数えない字の位置", () => {
  const I = "@matomezu/base:info"
  const deco = (text: string, start: number, end: number, d: Decoration) =>
    textOf(restyle(charsOf(text, "rich"), start, end, d), "rich")
  expect(deco("abc", 1, 2, { bold: true })).toBe("a**b**c")
  expect(deco("a**b**c", 1, 2, { bold: true })).toBe("abc")
  expect(deco("a**b**c", 0, 2, { bold: true })).toBe("**ab**c")
  expect(deco("abc", 1, 2, { color: W })).toBe("a{warn:b}c")
  expect(deco("a{warn:b}c", 1, 2, { color: I })).toBe("a{info:b}c")
  expect(deco("a{warn:b}c", 1, 2, { color: W })).toBe("abc")
  expect(deco("a{warn:b}c", 1, 2, { color: null })).toBe("abc")
  expect(deco("abc", 1, 1, { bold: true })).toBe("abc")
  expect(deco("気をつける所", 0, 3, { bold: true })).toBe("**気をつ**ける所")
  expect(deco("**気をつ**ける所", 0, 3, { color: W })).toBe("**{warn:気をつ}**ける所")
  // 改行をまたいでも、段落ごとに記号を書く
  expect(deco("ab\ncd", 1, 4, { bold: true })).toBe("a**b**\n**c**d")
  expect(styled({ bold: false, marker: false, color: W }, { color: W })).toEqual({
    bold: false,
    marker: false,
    color: null,
  })
  const typed = insertChars(charsOf("**a**", "rich"), 1, 1, "b", styleAt(charsOf("**a**", "rich"), 1))
  expect(textOf(typed, "rich")).toBe("**ab**")
  expect(textColorRef(W)).toBe("warn")
  expect(textColorRef("@ex/p:mark")).toBe("@ex/p:mark")
})

test("記号の字の前の \\ でただの文字になり、戻すときは記号に読める字にだけ \\ を置く", () => {
  expect(parseRich("\\*\\*a\\*\\*", "rich").map(plainOf)).toEqual(["**a**"])
  expect(parseRich("\\{warn:a\\}", "rich").map(plainOf)).toEqual(["{warn:a}"])
  expect(parseRich("C:\\path\\\\x", "rich").map(plainOf)).toEqual(["C:\\path\\x"])
  expect(parseRich("{warn:a\\}b}", "rich")[0]?.runs).toEqual([{ text: "a}b", bold: false, marker: false, color: W }])
  const plain = (text: string) =>
    textOf(
      [...text].map(ch => ({ ch, bold: false, marker: false, color: null })),
      "rich",
    )
  expect(plain("2*3 {a} C:\\x")).toBe("2*3 {a} C:\\x")
  expect(plain("**a**")).toBe("\\*\\*a\\*\\*")
  expect(plain("{warn:a}")).toBe("\\{warn:a}")
  expect(plain("a\\")).toBe("a\\\\")
  // 読み直すと同じ字と装飾になる
  for (const text of ["*a*", "a\\*b", "{x:}", "}", "\\", "**", "a{warn:b", "=a=", "==", "a\\=b"]) {
    const chars = [...text].map((ch, i) => ({
      ch,
      bold: i % 2 === 0,
      marker: i % 4 < 2,
      color: i % 3 === 0 ? W : null,
    }))
    expect(charsOf(textOf(chars, "rich"), "rich")).toEqual(chars)
  }
})

test("文字の色は定義の色を、テーマ、利用者の上書きの順に上書きする", () => {
  const plain = drawingPage("p1")
  expect(textColorsOf(CORE_CATALOG, plain).get(W)).toBe("#d97706")
  const themed = drawingPage("p1", { settings: { "@matomezu/base:page-theme": "@matomezu/base:matomezu" } })
  expect(textColorsOf(CORE_CATALOG, themed).get(W)).toBe("#b86e00")
  expect(textColorsOf(CORE_CATALOG, themed, { [W]: "#222222" }).get(W)).toBe("#222222")
  expect([...textColorsOf(CORE_CATALOG, plain).keys()]).toEqual([
    "@matomezu/base:success",
    "@matomezu/base:info",
    W,
    "@matomezu/base:error",
  ])
})

test("利用者の文字の色は利用者の設定の項目 text-colors で、値を丸ごと置き換え（null で既定に戻す）、テーマの色より強い。形の合わない色は断り、無い色の id は残す", () => {
  const store = newStore()
  const { state, actions } = store
  const set = (colors: Record<string, string> | null) =>
    actions.perform("@matomezu/base:settings-set", { values: { "@matomezu/base:text-colors": colors } }).ok
  const viewer = () => userSetting(CORE_CATALOG, state.getState().settings, "@matomezu/base:text-colors") as TextColors
  expect(set({ [W]: "#abcdef" })).toBe(true)
  expect(viewer()).toEqual({ [W]: "#abcdef" })
  const page = pagesOf(state.getState().books.b1!)[0]!
  expect(textColorsOf(CORE_CATALOG, page, viewer()).get(W)).toBe("#abcdef")
  expect(set({ [W]: "red" })).toBe(false)
  expect(set({ "@ex/p:none": "#000000" })).toBe(true)
  expect(viewer()).toEqual({ "@ex/p:none": "#000000" })
  expect(set(null)).toBe(true)
  expect(state.getState().settings).toEqual({})
  expect(viewer()).toEqual({})
  // 残した値が形に合わなければ、読むときに既定（値は捨てずに残す）
  const restored = restoreSettings({ "@matomezu/base:text-colors": { a: 1 } })
  expect(restored).toEqual({ "@matomezu/base:text-colors": { a: 1 } })
  expect(userSetting(CORE_CATALOG, restored, "@matomezu/base:text-colors")).toEqual({})
})

test("文字の色の上書きの 1 色を変えると、ほかの色の上書きは残り、消して 1 つも残らなければ値ごと消す", () => {
  expect(withTextColor(undefined, W, "#123456")).toEqual({ [W]: "#123456" })
  expect(withTextColor({ [W]: "#123456", x: "#000000" }, W, "#abcdef")).toEqual({ [W]: "#abcdef", x: "#000000" })
  expect(withTextColor({ [W]: "#123456", x: "#000000" }, W, undefined)).toEqual({ x: "#000000" })
  expect(withTextColor({ [W]: "#123456" }, W, undefined)).toBeUndefined()
})

test("マーカー: ==文字== は字の下に帯を引く装飾。太字・色と重ねられ、対にならない = は字のまま", () => {
  expect(parseRich("a==b==c", "rich")[0]?.runs).toEqual([
    { text: "a", bold: false, marker: false, color: null },
    { text: "b", bold: false, marker: true, color: null },
    { text: "c", bold: false, marker: false, color: null },
  ])
  expect(parseRich("**=={warn:x}==**", "rich")[0]?.runs).toEqual([{ text: "x", bold: true, marker: true, color: W }])
  expect(plainText("a==b", "rich")).toBe("a==b")
  expect(plainText("1 = 2", "rich")).toBe("1 = 2")
  expect(plainText("\\==a==", "rich")).toBe("==a==")
  // 戻すと読み直して同じ区切りになる
  for (const text of ["**a==b==**", "==**a**b==", "x=={warn:y}==", "a=", "==a=b=="])
    expect(parseRich(stringifyRich(parseRich(text, "rich"), "rich"), "rich")).toEqual(parseRich(text, "rich"))
})

test("マーカーを付け外しする: 範囲が全部マーカーなら外す", () => {
  const chars = charsOf("ab", "rich")
  expect(textOf(restyle(chars, 0, 2, { marker: true }), "rich")).toBe("==ab==")
  expect(textOf(restyle(charsOf("==ab==", "rich"), 0, 1, { marker: true }), "rich")).toBe("a==b==")
  expect(textOf(restyle(charsOf("==ab==", "rich"), 0, 2, { marker: true }), "rich")).toBe("ab")
})

test("行頭の点・番号: rich-heads の項目だけが、段落の頭の「- 」を点、「1. 」を書いたままの番号にする。記号はただの字に数えない", () => {
  const lists = parseRich("- 目的\n12. 手順\n普通の行\n-なし\n1.なし", "rich-heads")
  expect(lists.map(l => l.head)).toEqual([
    { kind: "item", mark: "•" },
    { kind: "item", mark: "12." },
    PLAIN_HEAD,
    PLAIN_HEAD,
    PLAIN_HEAD,
  ])
  expect(lists.map(plainOf)).toEqual(["目的", "手順", "普通の行", "-なし", "1.なし"])
  expect(plainText("- **太字**\n1. ==印==", "rich-heads")).toBe("太字\n印")
  // 読まない項目では書いたとおりの字
  expect(parseRich("- 目的", "rich")[0]).toEqual({
    head: PLAIN_HEAD,
    runs: [{ text: "- 目的", bold: false, marker: false, color: null }],
    end: "apart",
  })
  // 頭の \ は点・番号の記号をただの字にする（\ は描かない）
  expect(plainText("\\- 目的\n3\\. 手順", "rich-heads")).toBe("- 目的\n3. 手順")
  expect(parseRich("\\- 目的", "rich-heads")[0]?.head).toEqual(PLAIN_HEAD)
})

test("行頭の点・番号を文字列に戻すと、読み直して同じ行になる（ただの字の頭の点・番号には \\ を置く）", () => {
  for (const text of ["- a\n2. **b**\nc", "\\- a", "10\\. a", "- - a", "- ", "1. ==x=="])
    expect(stringifyRich(parseRich(text, "rich-heads"), "rich-heads")).toBe(text)
  const plain = [
    { head: PLAIN_HEAD, runs: [{ text: "- a", bold: false, marker: false, color: null }], end: "apart" as const },
  ]
  expect(stringifyRich(plain, "rich-heads")).toBe("\\- a")
  expect(stringifyRich(plain, "rich")).toBe("- a")
})

test("行頭の点・番号の段落は、印の列の幅を除いて折り返し、続きの行は字の頭をそろえる（hang）", () => {
  const font = TEXT_LOOK.body
  const text = `- ${"あ".repeat(30)}`
  const lines = wrapRich(text, 120, font, "rich-heads")
  expect(lines.length).toBeGreaterThan(1)
  expect(lines[0]?.head).toEqual({ kind: "item", mark: "•" })
  for (const l of lines.slice(1)) expect(l.head).toEqual({ kind: "hang", mark: "•" })
  for (const l of lines) expect(richWidth(l, font)).toBeLessThanOrEqual(120 + 1)
  expect(headWidth({ kind: "hang", mark: "•" }, font)).toBe(headWidth({ kind: "item", mark: "•" }, font))
  // 印の列を含めて … で切る
  const cut = clampRich(lines, 1, 120, font)[0]!
  expect(cut.head.kind).toBe("item")
  expect(richWidth(cut, font)).toBeLessThanOrEqual(120 + 1)
})

test("1 行につなぐ所では、点・番号の印を字の前に並べる", () => {
  expect(plainOf(joinedRich("- 目的\n- 相手\n3. 条件", "rich-heads"))).toBe("• 目的 • 相手 3. 条件")
  expect(plainOf(joinedRich("- 目的", "rich"))).toBe("- 目的")
})

test("行頭の点・番号の本文での置き換え: 位置は記号を数えない字の中。替えたあとの字は、字の中で替えたのと同じ", () => {
  const text = "- 目的を書く\n2. 相手"
  const plain = plainText(text, "rich-heads")
  const at = plain.indexOf("目的")
  const edits = [{ start: at, end: at + 2, text: "狙い" }]
  const mapped = richEdits(text, edits, "rich-heads")
  expect(mapped).not.toBe("none")
  let after = text
  for (const e of [...(mapped as { start: number; end: number; text: string }[])].reverse())
    after = after.slice(0, e.start) + e.text + after.slice(e.end)
  expect(after).toBe("- 狙いを書く\n2. 相手")
  expect(plainText(after, "rich-heads")).toBe(`${plain.slice(0, at)}狙い${plain.slice(at + 2)}`)
})

test("点・番号を読む本文を入力Formの字にすると、頭の記号は字のまま見せ、字のままの行には \\ を見せる。字から戻すと同じ本文になる", () => {
  for (const text of ["- a\n2. **b**\nc", "\\- a", "10\\. a", "- - a", "**- a**", "1. ==x==\n- {warn:y}"]) {
    const chars = charsOf(text, "rich-heads")
    expect(textOf(chars, "rich-heads")).toBe(text)
  }
  expect(
    charsOf("- a\n\\- b", "rich-heads")
      .map(c => c.ch)
      .join(""),
  ).toBe("- a\n\\- b")
})

test("点・番号の行を頭の記号ごと選んで太字・マーカーにしても、点・番号のまま、字だけに装飾が付く", () => {
  const text = "- 目的\n2. 開く"
  for (const d of [{ bold: true }, { marker: true }] as const) {
    const chars = charsOf(text, "rich-heads")
    const after = textOf(restyle(chars, 0, chars.length, d), "rich-heads")
    expect(parseRich(after, "rich-heads").map(l => l.head)).toEqual(parseRich(text, "rich-heads").map(l => l.head))
    expect(plainText(after, "rich-heads")).toBe(plainText(text, "rich-heads"))
  }
  // 字のままの行（\-）は、入力Formを通しても字のまま
  const literal = "\\- a\n3\\. b"
  expect(plainText(textOf(charsOf(literal, "rich-heads"), "rich-heads"), "rich-heads")).toBe("- a\n3. b")
})

test("マーカーの色は、ページのテーマの markerColor（無ければ既定の黄色）。帯はその色を CSS 変数で受ける", () => {
  const themed = drawingPage("p1", { settings: { "@matomezu/base:page-theme": "@matomezu/base:matomezu" } })
  expect(markerColorOf(CORE_CATALOG, themed)).toBe(MARKER_COLOR)
  const id = "@matomezu/base:matomezu"
  const theme = CORE_CATALOG.themes.get(id)!
  const catalog = {
    ...CORE_CATALOG,
    themes: new Map([...CORE_CATALOG.themes, [id, { ...theme, markerColor: "#88ddff" }]]),
  }
  expect(markerColorOf(catalog, themed)).toBe("#88ddff")
  expect(markerColorOf(catalog, drawingPage("p1"))).toBe(MARKER_COLOR)
  expect(markerVars("#88ddff")).toEqual({ "--text-marker": "#88ddff" })
  expect(MARKER_BACKGROUND).toContain("var(--text-marker, #ffe14d)")
})
