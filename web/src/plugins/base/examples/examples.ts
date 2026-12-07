// 作例: ページのタイプが定義に名乗る、そのタイプで書ける図の例（定義オブジェクトの拡張ポイントに書き足す）。書庫のデータには入らない。
// 利用者は書庫のサンプルのフォルダで見て、写して直す。AI は actions の作例の表で読み、アクションの定義の examples から名指される。
// 中身は言語を受けて組む 1 つの関数で、文だけを文言の表の訳で替える（AI には en で見せる）

import { readablePage } from "../../../core/book-read"
import type { ActionId, MessageKey, PageTypeId } from "../../../core/catalog"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { problem } from "../../../core/errors"
import { type Lang, translate } from "../../../core/i18n/i18n"
import { inspect } from "../../../core/inspect"
import type { ItemPage } from "../../../core/placed"
import { PAGE_ADD } from "../pages/page-add"
import { duplicateProblem } from "../pages/page-duplicate"
import { pageProblem } from "../pages/page-problems"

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
}

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // そのタイプの作例（並べる順）。名乗れるのは、ページを写せるタイプ（duplicatesPages）だけ
    examples?: readonly ExampleDef[]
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

// 機能台帳の言語（土台の英語と、言語パックの言語）
const langsOf = (catalog: CoreCatalog): Lang[] => [
  ...new Set<Lang>(["en", ...[...catalog.languagePacks.values()].map(p => p.lang)]),
]

const pluginOf = (id: string): string => id.slice(0, id.indexOf(":"))

// 作例の決まり: id が同じでない（E001）・名乗ったタイプのプラグインの id で始まる（E147）・タイプが page-add を使わせる（E151）・タイプがページを写せる（E148）・
// どの言語でも、そのタイプのページとして読め（形・holds）、ページの問題が無い（E149）。アクションが名指す作例が在る（E150）
export const EXAMPLES_CHECK: CatalogCheckDef = catalog => {
  const examples = examplesOf(catalog)
  const seen = new Set<string>()
  const problems = examples.flatMap(example => {
    const { type, def } = example
    if (seen.has(def.id)) return [problem("E001", { kind: "example", id: def.id })]
    seen.add(def.id)
    if (!def.id.startsWith(`${pluginOf(type)}:`)) return [problem("E147", { id: def.id, type })]
    // page-add を外したタイプのページは、持ち主のアクションだけが作る（作例を写して迂回させない）
    if (inspect(catalog, { kind: "type", action: PAGE_ADD.id, type }).value !== true)
      return [problem("E151", { id: def.id, type })]
    const lang = langsOf(catalog).find(l => {
      const page = examplePage(catalog, example, l)
      return readablePage(catalog, page, false) === undefined || pageProblem(catalog, page) !== null
    })
    if (lang !== undefined) return [problem("E149", { id: def.id, type, lang })]
    const undup = langsOf(catalog).some(l => duplicateProblem(catalog, examplePage(catalog, example, l)) !== null)
    return undup ? [problem("E148", { id: def.id, type })] : []
  })
  const named = new Set(examples.map(e => e.def.id))
  const actions = [...catalog.actions.values()].flatMap(a =>
    (a.examples ?? []).filter(id => !named.has(id)).map(id => problem("E150", { id: a.id as ActionId, example: id })),
  )
  return [...problems, ...actions]
}
