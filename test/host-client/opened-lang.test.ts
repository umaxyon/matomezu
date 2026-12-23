// 窓を開く言語（opened-lang.ts）と、その言語の訳を入れた画面の並び（plugins/ui.ts の builtinsIn）
import { expect, test } from "bun:test"
import type { LanguagePackDef } from "../../web/src/core/i18n/messages"
import { openedLang } from "../../web/src/host-client/opened-lang"
import { BUILTIN } from "../../web/src/plugins"
import { BUILTIN_UI, builtinsIn, SPLIT_LANGS } from "../../web/src/plugins/ui"
import { newStore } from "../support"

const KO = "@matomezu/language-ko:ko"
const LANG = "@matomezu/base:lang"

const FOLDER_TITLES = (BUILTIN as readonly { systemFolders?: readonly { title: string }[] }[])
  .flatMap(p => p.systemFolders ?? [])
  .map(f => f.title)
const ALWAYS = FOLDER_TITLES.length + 2

type Packed = readonly { languages?: readonly LanguagePackDef[] }[]
const packsOf = (plugins: unknown) => (plugins as Packed).flatMap(p => p.languages ?? [])
// 訳を持つ言語パックの言語（画面がいつも持つ、プラグイン自身の名前と説明・システムフォルダの名前だけのパックは除く）
const translated = (plugins: unknown) =>
  packsOf(plugins)
    .filter(l => Object.keys(l.messages).length > ALWAYS)
    .map(l => l.lang)

test("画面の並びは訳を持たず、エンジンの並びは全部の言語の訳を持つ。並ぶプラグインは同じ", () => {
  expect(translated(BUILTIN_UI)).toEqual([])
  expect(translated(BUILTIN).sort()).toEqual([...SPLIT_LANGS].sort())
  expect(BUILTIN_UI.map(p => p.id as string).sort()).toEqual(BUILTIN.map(p => p.id as string).sort())
})

// 言語を変えるアクションは、変えた先の言語のシステムフォルダの名前がほかのエントリと重なれば断る。窓も同じ答えにする
test("画面の並びも、システムフォルダの名前の訳は、エンジンの並びと同じ物を持つ", () => {
  const names = (plugins: unknown) =>
    packsOf(plugins).map(l => [l.lang, FOLDER_TITLES.map(t => (l.messages as Record<string, string>)[t] ?? "")])
  expect(names(BUILTIN_UI).flat(2)).not.toContain("")
  expect(new Map(names(BUILTIN_UI) as [string, string[]][])).toEqual(new Map(names(BUILTIN) as [string, string[]][]))
})

test("builtinsIn は、その言語の訳だけを、エンジンの並びと同じ中身で入れる。土台の言語ならそのまま", async () => {
  for (const pack of packsOf(BUILTIN)) {
    const plugins = await builtinsIn(pack.lang)
    expect(translated(plugins)).toEqual([pack.lang])
    expect(packsOf(plugins).find(l => l.id === pack.id)).toEqual(pack)
  }
  expect(translated(await builtinsIn("ja"))).toEqual([])
})

test("設定で選んだ言語、無ければ好む言語（受け持つ言語タグも見る）で開く。インスタンスの決める言語と同じ", () => {
  const cases: [Record<string, unknown>, string[], string][] = [
    [{ [LANG]: KO }, ["fr"], "ko"],
    [{}, ["fr-CA", "ko"], "fr"],
    [{}, ["zh-Hans-CN"], "zh-CN"],
    [{ [LANG]: "matomezu:ja" }, ["ko"], "ja"],
    [{ [LANG]: "@gone/pack:de" }, ["ko"], "ko"], // 機能台帳に無い言語パック
    [{}, ["eo"], "en"],
  ]
  for (const [settings, preferred, lang] of cases) {
    expect(openedLang(BUILTIN_UI, settings, preferred)).toBe(lang)
    expect(newStore({ settings, lang: preferred }).state.getState().lang).toBe(lang)
  }
})

test("追加プラグインの言語パックも選べる", () => {
  const added = [{ languages: [{ id: "@test/pack:ko", lang: "ko", name: "Ko", messages: {} }] }]
  expect(openedLang([...BUILTIN_UI, ...added], { [LANG]: "@test/pack:ko" }, ["en"])).toBe("ko")
})
