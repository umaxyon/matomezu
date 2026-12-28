// MCP 公開ツールの actions の元になる物を、台帳アセンブルの結果（Assembled）の機能台帳から書き出す。台帳アセンブルの結果は、呼ぶたびに引数で受ける

import type { z } from "zod"
import { type AIListOrder, aiListsOf } from "../core/ai-list"
import { PALETTE, PALETTE_MEANINGS } from "../core/color"
import type { CoreCatalog } from "../core/core-catalog"
import type { ActionDef } from "../core/def/action"
import { slideIsBackground } from "../core/def/page-type"
import type { SettingDef } from "../core/def/setting"
import { type SubjectDef, shownToAI } from "../core/def/subject"
import { translate } from "../core/i18n/i18n"
import { contentSchema } from "../core/placed"
import { settingSchema } from "../core/settings"
import {
  examplePage,
  examplesOf,
  growKindOf,
  pageShownToAi,
  pageTypeShapes,
  proposableSettings,
  textColorRef,
  themesFor,
} from "../plugins/base"
import type { Assembled } from "../store/plugin"
import { aiSchema } from "./ai-schema"

// MCP 公開ツールの actions の元になる物: 表ごとの全文（アクション・アイテム・設定などの args・props の JSON Schema まで）に、目次 index を添える。
// 全文は、機能台帳から AI に見せる物（利用者だけのアクションと、利用者だけが変える設定の項目は除く。AI が利用者に頼める物だけは、行える物と分けた表 proposable に入れる）を書き出したもの。名前は英語。
// 目次は、AI が最初に受け取る物: どの表も id と題名と、選ぶ・置き方を決めるのに要る物だけにし、全文は id を渡して取る。ページのタイプは、置き方を決める物と作例の id だけにする。
// 同じフィールドの名前を行ごとに繰り返さないように、id のほかに値が 1 つだけの表（題名だけの表と、意味だけの代表色）は、行の並びにせず id → 値にする。
// アクションは対象（target）ごと、アイテムは種類（kind）ごとにまとめてから id → 題名にする。値を 2 つ以上持つ表は行の並びのまま。
// アノテーションと郵便の種類は、説明（何の物かと、AI がする事）までを載せ、props の形は全文にだけ置く。
// 作例は目次に出さず、ページのタイプが並べる id から全文を取る。
// 言語パックは目次に出さず全文にだけ置き、スキンはどちらにも出さない（設定の言語・スキンの全文が値の並びを持つ。目次がパックやスキンの数だけ伸びないように）
export function aiCatalog(of: Assembled) {
  const tables = aiTables(of)
  const {
    actions,
    items,
    settings,
    proposable,
    subjects,
    pageTypes,
    annotations,
    mails,
    systemFolders,
    themes,
    colors,
    textColors,
  } = tables
  return {
    ...tables,
    pageTypes: pageTypes.map(({ indexDrawingGuide: _, ...t }) => t),
    index: {
      actions: titlesBy(actions, a => a.target),
      items: titlesBy(items, i => i.kind),
      settings: titles(settings),
      proposable: titlesBy(proposable, p => p.kind),
      subjects: titles(subjects),
      pageTypes: pageTypes.map(t => ({
        id: t.id,
        title: t.title,
        grouping: t.grouping,
        grows: t.grows,
        ...(t.indexDrawingGuide ? { drawingGuide: t.indexDrawingGuide } : {}), // 全文の指針を取るように促す 1 行
        ...(t.examples ? { examples: t.examples } : {}),
      })),
      annotations: annotations.map(a => ({ id: a.id, title: a.title, description: a.description })),
      mails: mails.map(m => ({ id: m.id, title: m.title, description: m.description })),
      systemFolders,
      themes: titles(themes),
      colors: Object.fromEntries(colors.map(c => [c.id, c.meaning])),
      textColors,
    },
  }
}

type Titled = { id: string; title: string }

// id → 題名
const titles = (rows: readonly Titled[]): Record<string, string> => Object.fromEntries(rows.map(r => [r.id, r.title]))

// まとめる値（対象・種類） → id → 題名
function titlesBy<T extends Titled>(
  rows: readonly T[],
  by: (row: T) => string,
): Record<string, Record<string, string>> {
  const groups: Record<string, Record<string, string>> = {}
  for (const r of rows) {
    const group = by(r)
    groups[group] = { ...groups[group], [r.id]: r.title }
  }
  return groups
}

function aiTables(of: Assembled) {
  const catalog = of.catalog.core
  const en = (key: string) => translate(catalog.messages, "en", key as never)
  // アクション 1 つの全文
  const actionRow = (a: ActionDef) => ({
    id: a.id,
    target: a.target,
    title: en(a.title),
    description: a.aiDescription,
    ...(a.receives ? { receives: a.receives } : {}),
    ...(a.examples?.length ? { examples: a.examples } : {}), // 使い方の例として名指す作例（examples の表の id）
    args: aiSchema(a.describeArgs?.(catalog) ?? a.args, catalog),
  })
  const settingRow = (d: SettingDef) => ({
    id: d.id,
    title: en(d.title),
    schema: aiSchema(settingSchema(catalog, d, "user"), catalog),
  })
  return {
    actions: [...catalog.actions.values()]
      // 届かなかった結果を受けるレシーバーは、AI からは使えない（リプライを受けるレシーバーは、send_message の replyTo の args の形を見せるために出す）
      .filter(a => !a.userOnly && !a.windowOnly && a.receives !== "undelivered")
      .map(actionRow),
    // 利用者限定の提案対象: AI は行えず、proposal-ask で利用者に頼める、利用者だけのアクションと設定の項目（base の proposable）
    proposable: [
      ...[...catalog.actions.values()]
        .filter(a => a.proposable)
        .map(a => ({ kind: "action" as const, ...actionRow(a) })),
      ...proposableSettings(catalog).map(d => ({ kind: "setting" as const, ...settingRow(d) })),
    ],
    pageTypes: [...catalog.pageTypes.values()].map(t => ({
      id: t.id,
      title: en(t.title),
      grouping: t.grouping, // binder のタイプのページは、そのタイプのバインダの中にだけ置ける
      grows: growKindOf(t), // 可変ページの決め方（base の growKindOf）
      items: t.items.allowed, // ページに置けるアイテム
      // ページの slide（形だけの並び）に置けるアイテムと、その並びがページの背景か本体か（無ければ null）。read_page には、背景は有無と文字だけが見える（page.background.texts）
      slide: t.slide ? { items: t.slide.allowed, role: slideIsBackground(t) ? "background" : "body" } : null,
      themes: themesFor(catalog, t.id).map(th => th.id), // そのタイプのページと中の形に当てられるテーマ（テーマタイプの重なりは、ここで計算して出す）
      ...(t.aiDrawn ? { drawn: t.aiDrawn.aiDescription } : {}), // read_page の drawn（ビューが描く物）の形と引き方
      ...(t.aiFieldsOutline ? { fieldsOutline: t.aiFieldsOutline.aiDescription } : {}), // read_page の outline で目次になるフィールドの形と引き方
      ...pageTypeShapesForAI(catalog, t.id),
      ...(t.examples?.length ? { examples: t.examples.map(e => e.id) } : {}), // そのタイプの作例（examples の表の id）
      ...(t.aiDrawingGuide ? { drawingGuide: t.aiDrawingGuide.guide } : {}), // 描くときの見せ方の判断の基準
      ...(t.aiDrawingGuide?.index ? { indexDrawingGuide: t.aiDrawingGuide.index } : {}), // 目次に出す 1 行（目次へ移し、全文からは外す）
    })),
    // 作例（ページのタイプが名乗る、そのタイプで書ける図の例）: いつ使うか（英語）と、英語で組んだページ（read_page と同じ見せ方）
    examples: examplesOf(catalog).map(e => ({
      id: e.def.id,
      type: e.type,
      title: en(e.def.title),
      description: e.def.aiDescription,
      page: pageShownToAi(catalog, examplePage(catalog, e, "en")),
    })),
    items: [...catalog.items.values()].map(i => ({
      id: i.id,
      kind: i.kind, // shape は置く形、connector は 2 つの形をつなぐもの
      title: en(i.title),
      size: i.kind === "shape" ? i.size : null,
      capabilities: i.capabilities, // できる事（connectable・resizable・nests と、プラグインが足した物。意味は MCP 公開ツール actions の説明）
      props: aiSchema(i.props, catalog),
      // 中身のフィールドの形（read_book のデータの、props のほかのフィールド。リストの行など）。中身を持つ形だけ。
      // 中の物の id は書かなくてよい（item-place が振る）
      ...(i.kind === "shape" && i.content ? { content: idsLeftOut(aiSchema(contentSchema(i), catalog)) } : {}),
    })),
    // 利用者の設定の項目（settings-set で変え、read_settings で読む）
    settings: [...catalog.userSettings.values()].filter(d => !d.userOnly).map(settingRow),
    // アノテーションの種類（read_book・read_page の annotations と view の awaiting の annotation は、この id）
    annotations: [...catalog.annotations.values()].map(a => ({
      id: a.id,
      title: en(a.title),
      description: a.aiDescription,
      props: aiSchema(a.props, catalog),
    })),
    // 対象の定義（レコードの種類。アクションの target はこの id のとき、perform の on は { record: レコードの id }（作るときは on を書かない））
    subjects: [...catalog.subjects.values()].filter(shownToAI).map(s => ({
      id: s.id,
      title: en(s.title),
      description: s.aiDescription + listSentence(s),
      record: aiSchema(s.record, catalog),
      // 一覧の既定の目次に載せない物（read_records の unlisted で include か only を付けると取れる）
      ...(s.aiListed ? { unlisted: s.aiListed.unlisted } : {}),
      // 索引キー（read_records の where に書ける名前と型。一覧の既定の並びを持つ種類だけが、索引キーで探す）
      ...(s.aiList && s.keys
        ? { keys: Object.fromEntries(Object.entries(s.keys).map(([name, key]) => [name, key.type])) }
        : {}),
    })),
    // 郵便の種類（read_records の郵便の mail は、この id）
    mails: [...catalog.mails.values()].map(m => ({
      id: m.id,
      title: en(m.title),
      description: m.aiDescription,
      props: aiSchema(m.props, catalog),
    })),
    // システムフォルダ（read_folder の systemFolder は、この id）: 何を入れるフォルダか。物を置かせないフォルダは holdsNothing（その意味は actions の説明に 1 回だけ書く）
    systemFolders: [...catalog.systemFolders.values()].map(f => ({
      id: f.id,
      title: en(f.title),
      ...(f.holdsNothing ? { holdsNothing: true } : {}),
      description: f.aiDescription,
    })),
    themes: [...catalog.themes.values()].map(th => ({ id: th.id, title: en(th.title) })),
    // 言語パック（言語の項目の値は、この id）とスキン
    languages: [...catalog.languagePacks.values()].map(p => ({ id: p.id, lang: p.lang, name: p.name })),
    colors: PALETTE.map(id => ({ id, meaning: PALETTE_MEANINGS[id] })),
    // 文字の装飾の文字の色（name は本文に書く名前: {name:文字}）
    textColors: [...catalog.textColors.values()].map(c => ({
      id: c.id,
      name: textColorRef(c.id),
      meaning: c.aiDescription,
    })),
  }
}

// ページのタイプ type のページが受ける形（ページを足す・直すアクションの settings と fields。無い物は null）
function pageTypeShapesForAI(catalog: CoreCatalog, type: string) {
  const shapes = pageTypeShapes(catalog, type)
  const json = (s: z.ZodObject | null) => (s ? aiSchema(s, catalog) : null)
  return {
    settings: json(shapes.settings),
    fields: { add: json(shapes.fields.add), update: json(shapes.fields.update) },
  }
}

// 種類の説明の後ろに付ける、一覧（read_records）の既定の並びと件数の文（索引キーで探す種類だけ。載せない物だけの一覧の並びが違えば、それも）
function listSentence(def: SubjectDef): string {
  const { list, unlistedList } = aiListsOf(def)
  if (!list) return ""
  const by = (l: AIListOrder) =>
    `by ${l.order.key} ${l.order.dir === "asc" ? "ascending" : "descending"}, ${l.limit} at a time`
  const unlisted =
    unlistedList &&
    (unlistedList.order.key !== list.order.key ||
      unlistedList.order.dir !== list.order.dir ||
      unlistedList.limit !== list.limit)
      ? ` With unlisted only, it lists ${by(unlistedList)}.`
      : ""
  return ` The list goes ${by(list)}.${unlisted}`
}

// JSON Schema の値 v のうち、id のフィールドを持つ物の形の、要るフィールド（required）から id を除いた物
function idsLeftOut<T>(v: T): T {
  if (Array.isArray(v)) return v.map(idsLeftOut) as T
  if (typeof v !== "object" || v === null) return v
  const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, idsLeftOut(x)]))
  const props = o.properties as Record<string, unknown> | undefined
  if (props && typeof props === "object" && "id" in props && Array.isArray(o.required))
    o.required = (o.required as unknown[]).filter(r => r !== "id")
  return o as T
}
