// 線: 同じページの 2 つの形（つなげる形。リストの行にはつながない）を結ぶ。from から to へ引き、同じ形なら自分に戻る線。
// 通り方は直線か折れ線（route。無ければページの既定）、端の形（startHead・endHead）、破線（dash）、キャプション（caption）を持つ。
// 端は自由か、形のふちの上に固定（exitAt・enterAt。ふちを左上から時計回りに一周した割合）。ピクトを持つ形の端は、ピクトか形の全体につながる（exitOn・enterOn。ふちはその四角のふち）。
// 接点パートを持つ形の端は、中身の 1 つ（exitPart・enterPart）の左右につなげる（そのときは固定の位置とつながる所を書かない）。手で直した折れ線の途中の区間（via）は、両端が固定のときだけ持つ。
// 道筋は持たず、つないだ形の位置から描くたびに決める（route.ts）
import { z } from "zod"
import type { CoreCatalog, ItemId, ItemPage, MessageKey } from "../../../plugin-api"
import { SHOWN_KINDS } from "../../../plugin-api"
import { allowedItems, richText, settingValue } from "../../base"
import { CAPTION_OFFSET_MAX } from "./caption"
import { canDrawLine } from "./connect"
import { linesBelongingPoints, linesBounds, linesDrawnPaths } from "./drawn"
import { HEADS } from "./heads"
import { kit } from "./kit"
import { END_ONS, lineGaps, linesHold, tidyLines, unpinLines } from "./placed"
import { shiftLines } from "./shift"

const ROUTES = ["straight", "elbow"] as const
export type LineRoute = (typeof ROUTES)[number]
const DASHES = ["solid", "dashed"] as const

// ふち一周の割合・線の長さに対する割合
const Frac = z.number().min(0).max(1)

// 線の項目（どれも書かなくてよい）
const lineFields = () => ({
  route: z.enum(ROUTES), // 直線か折れ線（無ければページの既定）
  dash: z.enum(DASHES), // 実線か破線（無ければ実線）
  startHead: z.enum(HEADS), // 始点の端の形（無ければ何も付けない）
  endHead: z.enum(HEADS), // 終点の端の形
  exitAt: Frac, // 始点の固定の位置（無ければ自由）
  enterAt: Frac, // 終点の固定の位置
  // 始点・終点がつながる所（ピクトを持つ形だけ。無ければ自動: 下から出入りするなら全体、ほかはピクト）
  exitOn: z
    .enum(END_ONS)
    .describe(
      "For a from item that has a picture apart from its caption: figure ends the line on the picture, whole on the whole item (picture and caption). Without it, whole when the line leaves through the bottom, else figure. exitAt then runs around that edge.",
    ),
  enterOn: z.enum(END_ONS).describe("As exitOn, for the to item."),
  // 始点・終点がつながる接点パート（中身の id。base の partsOf）。その中身の左右のうち、相手のいる側につながる
  exitPart: z
    .string()
    .min(1)
    .describe(
      "For a from item with rows a line can end on (such as a class's attributes and operations, or a table's columns): the id of the row the line leaves from. The line ends on that row's left or right side, whichever faces the other end. Not with exitAt or exitOn.",
    ),
  enterPart: z.string().min(1).describe("As exitPart, for the to item."),
  via: z.array(z.number()).min(1), // 手で直した途中の区間の位置（両端が固定で、引けるときだけ）
  caption: richText("Caption, drawn on the line (only spaces: none).", "rich"), // キャプション（空白だけなら無いのと同じ）
  captionAt: Frac, // キャプションの、線の長さに対する位置（無ければ真ん中）
  captionOffset: z.number().min(-CAPTION_OFFSET_MAX).max(CAPTION_OFFSET_MAX), // キャプションを線から離す px（進む向きの左が正）
})
type LineFields = ReturnType<typeof lineFields>

const optional = <T extends Record<string, z.ZodType>>(f: T) =>
  Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.optional()])) as { [K in keyof T]: z.ZodOptional<T[K]> }

// 変えるときに渡す形: 書いた項目だけを変え、null は消す（既定に戻す）
export const LinePatchSchema = z.strictObject(
  Object.fromEntries(Object.entries(lineFields()).map(([k, v]) => [k, v.nullable().optional()])) as {
    [K in keyof LineFields]: z.ZodOptional<z.ZodNullable<LineFields[K]>>
  },
)

// 線の既定の通り方（ページの設定の項目。線が自分の通り方を持たなければこれ）
export const LINE_ROUTE = kit.defineSetting({
  id: "line-route",
  holder: "page",
  title: "Line route",
  schema: z.enum(ROUTES).describe("How the page's lines run when they have no route of their own: straight or elbow"),
  default: "elbow",
  help: kit.message("Line route help"),
})

// 線は置いた形と次の決まりを持つ: つないだ組は間隔を広げる（placed.ts の lineGaps）、形が変わったあと引けなくなった手直しを消す（tidyLines）、
// 形を並べ直したら端の固定と手直しを外す（unpinLines）、中身をずらしたら手直しの点も一緒にずらす（shiftLines）、描いたときの外枠を測る（drawn.ts の linesBounds）、どの印刷区画に属するかを決める点は手で直した区間の折れ目（linesBelongingPoints）、両端がつなげる形にあり同じ組に 2 本無い（linesHold）。
// 描いた通り道とキャプションの札の四角を答える（linesDrawnPaths。ミニマップの絵と AI に見せる重なりが使う）
export const LINE = kit.defineConnector({
  id: "connector-line",
  kind: "connector",
  version: 1,
  title: "Line",
  capabilities: [],
  labelOf: line => line.props.caption ?? "", // 名前はキャプション（base の labelOf）
  // 探すのはキャプション（文字の装飾を読む。base の検索）で、line-update の searchReplace で替える
  search: {
    piecesOf: line =>
      line.props.caption ? [{ piece: "caption", text: line.props.caption, marks: "rich" as const }] : [],
  },
  toolbox: false,
  props: z.strictObject(optional(lineFields())),
  gaps: (lines, base) => {
    const linked = lineGaps(lines, 0)
    return (a, b) => Math.max(base(a, b), linked(a, b))
  },
  tidy: (lines, rects, setting) => tidyLines(lines, rects, setting(LINE_ROUTE) === "elbow"),
  unpin: unpinLines,
  shift: shiftLines,
  bounds: (lines, areas, setting) => linesBounds(lines, areas, setting(LINE_ROUTE) === "elbow"),
  printBelongingPoints: (lines, areas, setting) => linesBelongingPoints(lines, areas, setting(LINE_ROUTE) === "elbow"),
  holds: linesHold,
  canDraw: (page, from, to, catalog) => canDrawLine(catalog, page, from, to),
  idProps: ["exitPart", "enterPart"], // 接点パートは端の形の中身の id（写しが付け替える）
  drawnPathsOf: (lines, areas, setting) => linesDrawnPaths(lines, areas, setting(LINE_ROUTE) === "elbow"),
  // AI に見せる描いた色（ビューの CSS と同じ変数）
  aiPaint: { roles: { line: "var(--line-color)", text: "var(--line-text)" } },
  tokens: [
    // 線と端の形の色: 灰色を紙の色に 4 割混ぜた色（紙の色に合わせて変わる。半透明にしないのは、線が重なった区間だけ濃く見えないように）
    // 紙の明暗に合わせて線の色を持つテーマはその色を使う。
    {
      id: "line-color",
      value: "color-mix(in srgb, rgb(90, 90, 110) 40%, var(--theme-paper))",
      themeValues: {
        "@matomezu/base:calm": "var(--theme-line)",
        "@matomezu/base:letterpress": "var(--theme-line)",
        "@matomezu/base:fruit": "var(--theme-line)",
        "@matomezu/base:matomezu": "color-mix(in srgb, #45474b 55%, var(--theme-paper))",
      },
    },
    { id: "line-text", fallback: "text" }, // キャプションの文字の色
  ],
})

// タイプが線に渡す指定（ItemOptionTable）。captions は、始点が from のアイテムの線の、編集のダイアログに出すキャプションの候補（文言の鍵）
export interface LineOptions {
  captions?: readonly { from: readonly ItemId[]; words: readonly MessageKey[] }[]
}

// ページのタイプが線に渡す指定（無ければ空）
const lineOptionsOf = (catalog: CoreCatalog, page: Pick<ItemPage, "type">): LineOptions =>
  catalog.pageTypes.get(page.type)?.items.options?.[LINE.id] ?? {}

// 始点が from のアイテムの線の、キャプションの候補（文言の鍵）
export const captionWordsOf = (
  catalog: CoreCatalog,
  page: Pick<ItemPage, "type">,
  from: string,
): readonly MessageKey[] =>
  (lineOptionsOf(catalog, page).captions ?? []).flatMap(c =>
    (c.from as readonly string[]).includes(from) ? c.words : [],
  )

// 線の編集のダイアログ。開いたステージのブックの、ページ page の線 item の項目を変える
export const LINE_EDIT_DIALOG = kit.defineDialogWith<{ page: string; item: string }>()({
  id: "line-edit",
  title: "Edit line",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

// ページ page の線の既定が折れ線か（ページの既定、無ければ設定の既定）
export const elbowAt = (catalog: CoreCatalog, page: object): boolean =>
  settingValue(catalog, page, LINE_ROUTE) === "elbow"

// ページで線が使えるか（線のアイテムが、そのページのタイプで置けるアイテムに入っている）。線を引く操作と、線の既定の通り方の設定はこれで出し分ける
export const usesLines = (catalog: CoreCatalog, page: Pick<ItemPage, "type">): boolean =>
  allowedItems(catalog, page).includes(LINE.id)
