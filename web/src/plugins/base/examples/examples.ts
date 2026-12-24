// 作例: ページのタイプが定義に名乗る、そのタイプで書ける図の例（定義オブジェクトの拡張ポイントに書き足す）。書庫のデータには入らない。
// 利用者は書庫のサンプルのフォルダで見て、写して直す。AI は actions の作例の表で読み、アクションの定義の examples から名指される。
// 中身は言語を受けて組む 1 つの関数で、文だけを文言の表の訳で替える（AI には en で見せる）

import { readablePage } from "../../../core/book-read"
import type { ActionId, EnumValueTable, MessageKey, PageTypeId } from "../../../core/catalog"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { problem } from "../../../core/errors"
import { type Lang, translate } from "../../../core/i18n/i18n"
import { LANGUAGES } from "../../../core/i18n/messages"
import { idRefPaths } from "../../../core/id-ref"
import { inspect } from "../../../core/inspect"
import { splitId } from "../../../core/names"
import { type ItemPage, pagesDrawnOn } from "../../../core/placed"
import { PAGE_ADD } from "../pages/page-add"
import { duplicateProblem } from "../pages/page-duplicate"
import { pageProblem } from "../pages/page-problems"
import { ofAddedPlugin } from "../utils/added-plugin"

// 作例のページの中身: 紙と向きと、そのタイプのページのフィールド（アイテム・設定・タイプのフィールド・slide など）。id・タイプ・名前は作例から決まる
interface ExampleContent {
  paper: string
  orientation: "portrait" | "landscape"
  readonly [field: string]: unknown
}

// 作例 1 つ: id（<プラグインの id>:<名前>。kit.name で作る）、名前と「いつ使うか」（文言。利用者の言語）、
// AI 向けの「いつ使うか」の 1 行（英語）、中身（t は、そのときの言語で文言を引く関数）
export interface ExampleDef {
  id: string
  title: MessageKey
  whenToUse: MessageKey
  aiDescription: string
  content(t: (key: MessageKey) => string): ExampleContent
  // ツアー用データに写す使い方のツアー（列挙 usage-tour の値の id。値に needsExamples を書いたツアー）。写す並びは、機能台帳の作例の順。
  // ブックの中に 1 枚で写せる作例（バインダに入るタイプでなく、ほかの作例から描かない）だけが書ける（E455）
  usageTour?: keyof EnumValueTable
}

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // そのタイプの作例（並べる順）。名乗れるのは、ページを写せるタイプ（duplicatesPages）だけ
    examples?: readonly ExampleDef[]
    // そのタイプが何の物かの短い説明（文言）。サンプルの画面が、タイプの見出しの下と、作例を大きく見る所に出す。書かなければ出ない
    examplesDescription?: MessageKey
  }
  interface ActionExtras {
    // そのアクションの使い方の例として名指す作例の id（actions のアクションの全文で AI に見せる）
    examples?: readonly string[]
  }
}

// 作例 1 つと、それを名乗ったページのタイプ
export interface Example {
  type: PageTypeId
  def: ExampleDef
}

// 機能台帳の作例（ページのタイプの並び順、タイプの中は名乗った順）
export function examplesOf(catalog: CoreCatalog): Example[] {
  return [...catalog.pageTypes.values()].flatMap(t =>
    (t.examples ?? []).map(def => ({ type: t.id as PageTypeId, def })),
  )
}

// 使い方のツアー tour のツアー用データに写すと名乗った作例（機能台帳の作例の順）
export const tourExamplesOf = (catalog: CoreCatalog, tour: string): Example[] =>
  examplesOf(catalog).filter(e => e.def.usageTour === tour)

// 作例 example を言語 lang で組んだページ（id は作例の id。書庫に無いページとして描き、写すときに id を振り直す）
export function examplePage(catalog: CoreCatalog, example: Example, lang: Lang): ItemPage {
  const t = (key: MessageKey) => translate(catalog.messages, lang, key)
  return {
    ...example.def.content(t),
    kind: "page",
    id: example.def.id,
    type: example.type,
    title: t(example.def.title),
  } as unknown as ItemPage
}

// 作例のページ page の形が描くのに使う、ほかの作例の id（drawsFrom の先のうち、機能台帳の作例の物。並びは初めに出た順）
function examplesDrawnOn(catalog: CoreCatalog, page: ItemPage): string[] {
  const named = new Set(examplesOf(catalog).map(e => e.def.id))
  return [...new Set(pagesDrawnOn(catalog, page))].filter(id => named.has(id))
}

// 作例 example と、その形が描くのに使う作例を、たどって全部（example が先頭。同じ作例は 1 度だけ）
export function examplesWith(catalog: CoreCatalog, example: Example): Example[] {
  const all = examplesOf(catalog)
  const found = [example]
  // 並びをたどりながら末尾に足す（for...of は足した物もたどる）
  for (const e of found) {
    for (const id of examplesDrawnOn(catalog, examplePage(catalog, e, "en"))) {
      const next = all.find(e => e.def.id === id)
      if (next && !found.includes(next)) found.push(next)
    }
  }
  return found
}

// 値 value（ページの中身）の、置いた物の項目 props のうち id の入る所（idRef）の値を、表 renamed で置き換えた写し（表に無い値はそのまま）
export function renamedRefs<T>(catalog: CoreCatalog, value: T, renamed: ReadonlyMap<string, string>): T {
  if (Array.isArray(value)) return value.map(v => renamedRefs(catalog, v, renamed)) as T
  if (typeof value !== "object" || value === null) return value
  const { item } = value as { item?: unknown }
  const def = typeof item === "string" ? catalog.items.get(item) : undefined
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      k === "props" && def ? renamedAt(def.props, v, renamed) : renamedRefs(catalog, v, renamed),
    ]),
  ) as T
}

// 項目 props の、形 schema で id の入る所の値を、表 renamed で置き換えた写し
function renamedAt(schema: Parameters<typeof idRefPaths>[0], props: unknown, renamed: ReadonlyMap<string, string>) {
  const paths = idRefPaths(schema, props).filter(path => renamed.has(valueAt(props, path) as string))
  if (paths.length === 0) return props
  // 常駐のエンジン（goja）に structuredClone は無い
  const next = JSON.parse(JSON.stringify(props)) as Record<string | number, unknown>
  for (const path of paths) {
    const last = path.at(-1)
    const holder = valueAt(next, path.slice(0, -1)) as Record<string | number, unknown>
    if (last !== undefined) holder[last] = renamed.get(holder[last] as string)
  }
  return next
}

const valueAt = (value: unknown, path: readonly (string | number)[]): unknown =>
  path.reduce<unknown>(
    (o, k) => (typeof o === "object" && o !== null ? (o as Record<string, unknown>)[k] : undefined),
    value,
  )

// 機能台帳の言語（土台の英語と、言語パックの言語）
const langsOf = (catalog: CoreCatalog): Lang[] => [
  ...new Set<Lang>(["en", ...[...catalog.languagePacks.values()].map(p => p.lang)]),
]

// 追加プラグインの言語パックが訳を変えうる言語。英語を変えるパックがあれば、訳の無い文に英語を出すほかの言語も変わるので、全部の言語
function addedLangsOf(catalog: CoreCatalog): Lang[] {
  const added = [...catalog.languagePacks.values()].filter(p => !LANGUAGES.includes(p) && ofAddedPlugin(catalog, p.id))
  const langs = [...new Set(added.map(p => p.lang))]
  return langs.includes("en") ? langsOf(catalog) : langs
}

// 作例の決まり: id が同じでない（E001）・名乗ったタイプのプラグインの id で始まる（E147）・タイプが page-add を使わせる（E151）・タイプがページを写せる（E148）・
// どの言語でも、そのタイプのページとして読め（形・holds）、ページの問題が無い（E149）。アクションが名指す作例が在る（E150）。
// 形が描くのに使うページ（drawsFrom）は、ほかの作例を指す（E439。写すと、指す先の作例も写す）。
// 言語ごとに組んで確かめる物（E148・E149）は重いので、ビルトインの作例は、追加プラグインが訳を変えうる言語だけを確かめる（ビルトインだけで決まる組はテストが確かめる）
export const EXAMPLES_CHECK: CatalogCheckDef = catalog => {
  const examples = examplesOf(catalog)
  const seen = new Set<string>()
  const named = new Set(examples.map(e => e.def.id))
  const all = langsOf(catalog)
  const changed = addedLangsOf(catalog)
  const problems = examples.flatMap(example => {
    const { type, def } = example
    if (seen.has(def.id)) return [problem("E001", { kind: "example", id: def.id })]
    seen.add(def.id)
    if (splitId(def.id).owner !== splitId(type).owner) return [problem("E147", { id: def.id, type })]
    // page-add を外したタイプのページは、持ち主のアクションだけが作る（作例を写して迂回させない）
    if (inspect(catalog, { kind: "type", action: PAGE_ADD.id, type }).value !== true)
      return [problem("E151", { id: def.id, type })]
    const langs = ofAddedPlugin(catalog, def.id) ? all : changed
    const lang = langs.find(l => {
      const page = examplePage(catalog, example, l)
      return readablePage(catalog, page, false) === undefined || pageProblem(catalog, page) !== null
    })
    if (lang !== undefined) return [problem("E149", { id: def.id, type, lang })]
    const undup = langs.some(l => duplicateProblem(catalog, examplePage(catalog, example, l)) !== null)
    if (undup) return [problem("E148", { id: def.id, type })]
    const drawn = pagesDrawnOn(catalog, examplePage(catalog, example, "en")).find(id => !named.has(id))
    return drawn === undefined ? [] : [problem("E439", { id: def.id, page: drawn })]
  })
  const actions = [...catalog.actions.values()].flatMap(a =>
    (a.examples ?? []).filter(id => !named.has(id)).map(id => problem("E150", { id: a.id as ActionId, example: id })),
  )
  return [...problems, ...actions]
}
