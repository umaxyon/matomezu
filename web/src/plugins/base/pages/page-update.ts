// ページを変える: アクション page-update（ページの名前と、紙・向き・可変ページか、タイプが選んだページの設定の項目（plugins/base/book-settings）と、タイプがページに足したフィールド（page-fields.ts））

import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"
import { GROW_CHOICES, ORIENTATIONS } from "../../../core/def/paper"
import type { ItemPage } from "../../../core/placed"
import { withPageSettings } from "../book-look/page-settings"
import { settingsIdShape, tidyPage } from "../book-settings"
import { kit } from "../kit"
import { growsValue, withGrows } from "../place/grow"
import { contentIdMaker } from "../utils/ids"
import { PAGE_SETTINGS_TEXT } from "./page-add"
import { growsDeclined, paperDeclined, paperUnusedDeclined, problemDeclined } from "./page-declined"
import { fieldsIdShape, writeFields } from "./page-fields"
import { pageProblem } from "./page-problems"
import { titleDeclined } from "./page-title"
import { canChoose, paperWorks, typePaperChoices } from "./pages"

const ARGS = z.strictObject({
  title: z.string().trim().min(1).optional(),
  paper: z.string().min(1).optional(), // 紙の id
  orientation: z.enum(ORIENTATIONS).optional(),
  grows: z.union([z.boolean(), z.enum(GROW_CHOICES)]).optional(), // 可変ページにするか、選んだ増やす向き（place/grow.ts の growsValue）
  // ページのタイプが足す項目と、タイプがページに足したフィールド（形はタイプが決め、AI にはページのタイプの全文で見せる）
  settings: z.record(z.string(), z.unknown()).optional().describe(PAGE_SETTINGS_TEXT),
  fields: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      "The fields its page type adds to its pages: their shape is fields.update in the page type, read with actions ids [the page type's id] before sending them",
    ),
})

// page-update の引数の、値で変わる所の形（タイプごとの設定の項目とフィールドのどれか）。機能台帳だけで決まるので、機能台帳ごとに 1 回だけ組み立てる
// （perform が引数を通すたびに列挙の印を辿るため）
const UPDATE_SHAPES = new WeakMap<CoreCatalog, z.ZodType>()
function updateShapeOf(catalog: CoreCatalog): z.ZodType {
  const known = UPDATE_SHAPES.get(catalog)
  if (known) return known
  const made = z.object({
    settings: settingsIdShape(catalog).optional(),
    fields: fieldsIdShape(catalog, "update").optional(),
  })
  UPDATE_SHAPES.set(catalog, made)
  return made
}

// ページ page の、渡した項目だけを変える。名前は前後の空白を除いて 1 字以上（空にはできない）。
// 紙と向きはタイプの規定の中から選ぶ（バインダの中のページが同じバインダのほかのページとそろうかは、ブックの決まりが確かめる）。可変ページはタイプが増やす向きの決め方を持つときだけで、向きはタイプが選べるものの中から。
// 形が紙からはみ出すなら、ノーマライズステップ（variable-pages.ts）が断る（可変ページの広さは、紙の大きさで区切った印刷区画を増やして決まる）。
// settings はページのタイプが選んだ項目だけ（null は消す。形に合わない・選んでいないタイプなら断る）。設定を変えたらページを整える（tidyPage）。
// fields はタイプがページに足したフィールドだけで、受け方はタイプが決められる（決めていなければ、書いたフィールドを丸ごと替える。形に合わない・フィールドの無いタイプなら断る）。
// 受け方が結果を返せば、結果の fields に入れて返す。変えたページにタイプが問題を知らせれば断る（page-problems.ts）
export const PAGE_UPDATE = kit.defineAction({
  id: "page-update",
  attach: { pages: true },
  aiDescription:
    "Change a page: title (not empty; its page type may limit the title an AI gives, refused with how; refused (title-taken) when another entry in the same place has that title), paper and orientation (among the page type's, which a refusal lists; refused if the page's shapes or lines would not fit, and for a page type that does not use paper), grows (the ways to grow by whole papers or true, as in page-add; false keeps it to one paper; refused if the shapes or lines would not fit), fields (the page's own fields its page type adds, each replaced whole unless its page type says otherwise; what the page type returns comes back in fields) and settings, the ones its page type has (keyed by the setting's id): their shapes are in the page type, so read it with actions ids [the page type's id] first. Only what is given changes; null removes a setting (it then takes its default). The type of a page cannot be changed.",
  title: "Update page",
  target: "page",
  args: ARGS,
  // id の入る所は、タイプごとの形のどれかで辿る（ページのタイプは引数に無い）
  argsShapeFor: (_, catalog) => updateShapeOf(catalog),
  permissionScope: "page",
  run: (found, args, ctx) => {
    const refused = titleDeclined(ctx.catalog, ctx.actor, found.type, args.title)
    if (refused) return refused
    const written = writeFields(ctx.catalog, found, args.fields, "update", contentIdMaker(found, ctx.newId))
    if ("declined" in written) return written
    const papered = withPaper(ctx.catalog, written.page, args)
    if ("declined" in papered) return papered
    const page = { ...papered, ...(args.title === undefined ? {} : { title: args.title }) }
    const result = written.result === undefined ? {} : { fields: written.result }
    const set = args.settings === undefined ? page : withPageSettings(ctx.catalog, page, args.settings)
    if ("declined" in set) return set
    const next = args.settings === undefined ? page : tidyPage(ctx.catalog, set)
    const problem = pageProblem(ctx.catalog, next)
    if (problem) return problemDeclined(ctx.catalog, problem)
    return { next, result }
  },
})

// ページ page の紙・向き・可変ページかを args のとおりにしたもの（どれも渡さなければ page のまま）。選べない紙・向き・増やす向き、可変ページを作れないタイプなら、どれかを添えた断り
function withPaper(catalog: CoreCatalog, page: ItemPage, args: z.infer<typeof ARGS>): ItemPage | Declined {
  if (args.paper === undefined && args.orientation === undefined && args.grows === undefined) return page
  if ((args.paper !== undefined || args.orientation !== undefined) && !paperWorks(catalog, page.type))
    return paperUnusedDeclined(page.type)
  const choice = { paper: args.paper ?? page.paper, orientation: args.orientation ?? page.orientation }
  const choices = typePaperChoices(catalog, page.type)
  if (!canChoose(choices, choice)) return paperDeclined(choice, choices)
  const grows = args.grows === undefined ? page.grows : growsValue(catalog, page.type, args.grows)
  if (grows === null) return growsDeclined(page.type, args.grows ?? false)
  // 中身のずらしと、形と線が紙に入るかの確かめは、ノーマライズステップ（variable-pages.ts）がする
  return withGrows({ ...page, ...choice }, grows)
}
