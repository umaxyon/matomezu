import { expect, test } from "bun:test"
import { detectLang, langTagsOf, type Params, translate } from "../../web/src/core/i18n/i18n"
import { defineMessages, type LanguagePackDef } from "../../web/src/core/i18n/messages"
import { joinMessages } from "../../web/src/plugins/base/utils/join-messages"
import { CORE_CATALOG } from "../support"

test("英語は鍵のまま、ほかの言語は表の訳を出し、{name} を値で置き換える", () => {
  expect(translate(CORE_CATALOG.messages, "en", "@matomezu/base:Page {n}", { n: 3 })).toBe("Page 3")
  expect(translate(CORE_CATALOG.messages, "ja", "@matomezu/base:Page {n}", { n: 3 })).toBe("ページ 3")
  expect(translate(CORE_CATALOG.messages, "ja", "@matomezu/base:Split screen")).toBe("画面を分割")
})

test("値が { message } なら、その鍵の文言を同じ言語で出して埋める", () => {
  const params: Params = { name: "設計メモ", reason: { message: "@matomezu/base:Locked" } }
  expect(translate(CORE_CATALOG.messages, "ja", '@matomezu/base:{reason}: "{name}"', params)).toBe(
    "「設計メモ」がロック中",
  )
  expect(translate(CORE_CATALOG.messages, "en", '@matomezu/base:{reason}: "{name}"', params)).toBe('Locked: "設計メモ"')
})

test("訳の中の {name} は、英語の鍵と同じものを使う", () => {
  const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
  for (const [key, langs] of CORE_CATALOG.messages)
    for (const [lang, text] of Object.entries(langs))
      expect({ key, lang, names: names(text) }).toEqual({ key, lang, names: names(key) })
})

test("訳の無い言語と表に無い鍵は、英語の鍵をそのまま出す", () => {
  expect(translate(CORE_CATALOG.messages, "nl", "@matomezu/base:Page {n}", { n: 2 })).toBe("Page 2")
  expect(translate(new Map(), "ja", "@matomezu/base:Page {n}", { n: 2 })).toBe("@matomezu/base:Page 2")
})

const pack = (lang: string, alsoFor?: string[]): LanguagePackDef => ({
  id: `p:${lang}`,
  lang,
  name: lang,
  messages: {},
  alsoFor,
})

test("好む言語の並びから、言語タグを長い方から短くして、受け持つ言語のある最初の物を選ぶ。大文字小文字は見ない。無ければ英語", () => {
  const base = [pack("en"), pack("ja"), pack("de"), pack("ko")]
  const cn = pack("zh-CN", ["zh", "zh-Hans", "zh-SG"])
  const tw = pack("zh-TW", ["zh-Hant", "zh-HK", "zh-MO"])
  const cases: [string[], LanguagePackDef[], string][] = [
    [["ja-JP", "en"], base, "ja"],
    [["en-US", "ja"], base, "en"],
    [["fr", "ja"], base, "ja"],
    [["fr"], base, "en"],
    [[], base, "en"],
    [["JA-jp"], base, "ja"],
    [["ko-KR"], base, "ko"],
    [["zh-cn"], [...base, cn], "zh-CN"],
    [["zh"], [...base, cn], "zh-CN"],
    [["zh-SG"], [...base, cn], "zh-CN"],
    [["zh-Hans-CN"], [...base, cn], "zh-CN"],
    [["zh-Hant-TW"], [...base, cn], "zh-CN"],
    [["zh-HK"], [...base, cn], "zh-CN"],
    [["zh-Hant-TW"], [...base, cn, tw], "zh-TW"],
    [["zh-HK"], [...base, cn, tw], "zh-TW"],
    [["zh-TW"], [...base, cn, tw], "zh-TW"],
    [["zh"], [...base, cn, tw], "zh-CN"],
    [["zh-TW", "ja"], base, "ja"],
  ]
  for (const [preferred, packs, want] of cases)
    expect([preferred, detectLang(preferred, langTagsOf(packs).tags)]).toEqual([preferred, want])
})

test("ほかのパックの言語でもある alsoFor と、2 つの言語が alsoFor に書いた言語タグは、どちらにも寄せない", () => {
  const { tags, shadowed, shared } = langTagsOf([
    pack("en"),
    pack("zh-CN", ["zh", "zh-TW"]),
    pack("zh-SG", ["zh"]),
    pack("zh-TW"),
  ])
  expect(tags.get("zh")).toBeUndefined()
  expect(tags.get("zh-tw")).toBe("zh-TW")
  expect(shadowed.map(s => [s.pack.lang, s.tag, s.other])).toEqual([["zh-CN", "zh-TW", "zh-TW"]])
  expect(shared.map(s => [s.pack.lang, s.tag, s.other])).toEqual([["zh-SG", "zh", "zh-CN"]])
})

test("フォルダごとの表を joinMessages で 1 つにする。同じ訳の重なりは通し、同じ鍵に違う訳を書くと型の誤り", () => {
  const a = defineMessages({
    Create: { en: "Create", ja: "作成" },
    "Read by AI": { en: "Read by AI", ja: "AI が読みました" },
  })
  const b = defineMessages({ Create: { en: "Create", ja: "作成" }, Read: { en: "Read", ja: "既読" } })
  const joined = joinMessages(a, b)
  joined.Read.ja satisfies "既読"
  expect(Object.keys(joined)).toEqual(["Create", "Read by AI", "Read"])
  const c = defineMessages({ "Read by AI": { en: "Read", ja: "既読" } })
  // @ts-expect-error 同じ鍵 "Read by AI" に違う訳
  joinMessages(a, c)
})
