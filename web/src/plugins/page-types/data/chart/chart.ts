// チャート: データセット（dataset/dataset.ts のページ）を 1 つ指し（dataset）、その表を表かグラフで見せる形。指していない間・指す先が無い間は、点線の枠に「No Data」と出す。
// 見た目（view）は表・棒・折れ線・円・散布図・レーダー・数字のカードから選び、既定は表。表はデータセットのページが持ち、チャートは持たない（描くときに drawsFrom の先を読む）。
// グラフの軸は、表の列を id で名指す（x・series・label）。表に無い列や型の合わない列を名指した軸は、描くときに外し、軸が無ければ既定の列を選ぶ（axes.ts の drawnAxes。データには残さない）。
// リストの行と同じキャプションと本文（文字の領域。base の CaptionBodyProps）を、表やグラフの上か下に置ける（出さないこともできる。areas.ts）。
// 置くときはダイアログを開かずに、データセットを指さないまま置く。指す先と見せ方は編集のダイアログ（data-edit）で選ぶ
import { z } from "zod"
import type { ShapeEditArgs } from "../../../../plugin-api"
import { idRef, SHOWN_KINDS } from "../../../../plugin-api"
import { ColorSchema, STAR_COUNT, STAR_STEPS, textProps } from "../../../base"
import { kit } from "../kit"
import { captionWidthOf, dataShownLines, dataTruncated } from "./areas"
import { drawnAxesDiff } from "./axes"
import { NO_TABLE, tableIn } from "./table-in"

// 見た目: 表（table）・棒（bar）・折れ線（line）・円（pie）・散布図（scatter）・レーダー（radar）・数字のカード（card）
export const CHART_VIEWS = ["table", "bar", "line", "pie", "scatter", "radar", "card"] as const
export type ChartViewKind = (typeof CHART_VIEWS)[number]
// 見た目の名前（文言の鍵。ダイアログの選択肢と、グラフの読み上げ）
export const CHART_VIEW_TITLES = {
  table: "Table",
  bar: "Bar chart",
  line: "Line chart",
  pie: "Pie chart",
  scatter: "Scatter chart",
  radar: "Radar chart",
  card: "Number cards",
} as const satisfies Record<ChartViewKind, string>

// 棒と折れ線を重ねるときの、系列ごとの描き方
const SERIES_CHARTS = ["bar", "line"] as const
export type SeriesChart = (typeof SERIES_CHARTS)[number]

// 描き方を持たない系列の描き方（見た目に従う）
export const defaultChart = (view: ChartViewKind): SeriesChart => (view === "line" ? "line" : "bar")

// 系列ごとに棒か折れ線かを変えて描く見た目か（縦向きの棒と折れ線。横向きの棒には折れ線を重ねず、どの系列も棒）
export const mixesCharts = (view: ChartViewKind, bar: ChartProps["bar"]): boolean =>
  view === "line" || (view === "bar" && bar === "vertical")

// 項目の並べ方（sort）が効くか: 円と、棒で描く系列のある棒・折れ線のグラフ。折れ線だけなら、隣どうしのつながりを読むので表の順のまま。
// charts は系列ごとの描き方（持たない系列は undefined）。系列がまだ無ければ、見た目の描き方で決める
export function sortsRows(
  view: ChartViewKind,
  bar: ChartProps["bar"],
  charts: readonly (SeriesChart | undefined)[],
): boolean {
  if (view === "pie") return true
  if (view !== "bar" && view !== "line") return false
  if (!mixesCharts(view, bar)) return true
  const drawn = charts.length > 0 ? charts : [undefined]
  return drawn.some(c => (c ?? defaultChart(view)) === "bar")
}

// 系列: 値の列 1 つ。棒・折れ線の系列はどれも同じ縦軸 1 本に描く
// 数字のカードの、前の行との差: 出さない（none）・上がると良い値（up-good）・下がると良い値（down-good）
export const CARD_DELTAS = ["none", "up-good", "down-good"] as const
export type CardDelta = (typeof CARD_DELTAS)[number]
export const CARD_UNIT_MAX = 20
const SeriesSchema = z.strictObject({
  column: z.string().min(1), // 値の列（数の列）の id
  chart: z.enum(SERIES_CHARTS).optional(), // 描き方（無ければ見た目に従う）
  unit: z
    .string()
    .min(1)
    .max(CARD_UNIT_MAX)
    .optional()
    .describe("Unit written after the value on a number card (such as %, 件 or 日)"),
  delta: z
    .enum(CARD_DELTAS)
    .optional()
    .describe(
      "Whether a number card shows the change from the previous row: not at all (none, the default), green when it went up and red when down (up-good), or the other way round (down-good)",
    ),
})
export type Series = z.infer<typeof SeriesSchema>
// 系列の数の上限（グラフの系列の色の数）
export const MAX_SERIES = 8

const BAR_DIRECTIONS = ["vertical", "horizontal"] as const
// 項目の文字が入りきらないとき: 間を飛ばす（skip）か、45 度に傾けて、まだ入らなければ間を飛ばす（rotate）
const CROWDS = ["skip", "rotate"] as const
// 間を飛ばすときに出す文字: 等間隔（even）・値の多い順（top）・選んだ行だけ（picked）
const SKIPS = ["even", "top", "picked"] as const
const SORTS = ["none", "desc", "asc"] as const

// 文字の領域（キャプションと本文）の置き場所: グラフや表の上（top）・下（bottom）・出さない（none）
export const TEXT_ATS = ["top", "bottom", "none"] as const
// 外枠: 線と塗りと影で囲む（line）・描かない（none。大きさと中の並びは line と同じ）
const BORDERS = ["line", "none"] as const

// 表の星の右に値の数を出すか
const STAR_VALUE_SHOWNS = ["hidden", "shown"] as const
// 表の星の塗った星の色のテーマキー
export const DATA_STAR_FILL = { id: kit.name("data-star-fill"), value: "#f5b301" } as const

// 表の列のセルのビジュアル: バッジ（badge）か星（stars。数の列だけ）。書いていない列は文字のまま
const CellVisualSchema = z.discriminatedUnion("visual", [
  z.strictObject({
    visual: z.literal("badge"),
    colors: z
      .record(z.string(), z.string().min(1))
      .default({})
      .describe(
        "Cell text → text color. Every cell is drawn as a badge: filled with the text color of its text (a name as in rich text: success, info, warn, error, or a plugin's color id), or plain gray when its text is not a key",
      ),
  }),
  z.strictObject({
    visual: z.literal("stars"),
    max: z
      .number()
      .int()
      .min(STAR_COUNT.min)
      .max(STAR_COUNT.max)
      .default(STAR_COUNT.default)
      .describe(`How many stars are drawn (${STAR_COUNT.min} to ${STAR_COUNT.max})`),
    step: z
      .enum(STAR_STEPS)
      .default("whole")
      .describe(
        "The step the value is drawn in: whole stars (whole) or half stars (half). A value between steps is rounded to the nearest; below 0 draws none, above max draws all",
      ),
    valueShown: z
      .enum(STAR_VALUE_SHOWNS)
      .default("hidden")
      .describe("Whether the value is also written as a number right of the stars (shown) or not (hidden)"),
    color: ColorSchema.optional().describe(
      "The color of the filled stars (a theme color name or #rrggbb). Without it, the theme's star color",
    ),
  }),
])
export type CellVisual = z.output<typeof CellVisualSchema>
export type StarsVisual = Extract<CellVisual, { visual: "stars" }>

export const ChartPropsSchema = z.strictObject({
  dataset: idRef(z.string().min(1))
    .optional()
    .describe(
      "Id of the dataset page whose table it shows (a page in the datasets folder). Without it, or while that page does not exist, it shows No Data",
    ),
  ...textProps("center", false), // キャプション・区切り線・本文と寄せ（キャプションは中央寄せ）
  textAt: z
    .enum(TEXT_ATS)
    .default("top")
    .describe(
      "Where the caption and body sit: above the table or chart (top), below it (bottom), or not shown (none, keeping them in the data)",
    ),
  border: z
    .enum(BORDERS)
    .default("line")
    .describe(
      "The outer border: a line with a fill and a shadow (line), or none drawn (none; the size and the layout inside stay the same)",
    ),
  bodyWidth: z
    .number()
    .positive()
    .optional()
    .describe(
      "Width in pixels of the column the body wraps in, as in a box: never narrower than the caption; without it, the body fills the item's inside",
    ),
  theme: z.string().min(1).optional(), // チャートに当てるテーマの id（無ければページのテーマ）
  view: z
    .enum(CHART_VIEWS)
    .default("table")
    .describe(
      "How the table is shown: table, bar, line, pie, scatter, radar (a table of 3 to 6 rows) or card (number cards: one card per series, with the column's name and its value in one row, cardRow). Choosing a chart picks default axes when none are chosen: x the first column and series the first other number column (scatter: the first two number columns)",
    ),
  x: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Id of the column along the category axis (bar, line), of the slice labels (pie), of the X values (scatter, a number column) or of the spoke labels (radar: one spoke a row, clockwise from 12 o'clock in the table's order); card names the rows by it",
    ),
  series: z
    .array(SeriesSchema)
    .max(MAX_SERIES)
    .default([])
    .describe(
      "The value columns (number columns, each once), drawn on one value axis. pie uses the first as the slice sizes and scatter the first as the Y values; radar draws each as one polygon; card draws one card each. chart (bar or line) draws one series differently from the view, to combine bars and lines in a vertical bar or line chart; use it only for values of the same unit",
    ),
  label: z.string().min(1).optional().describe("Id of the column naming each point of a scatter chart"),
  bar: z.enum(BAR_DIRECTIONS).default("vertical").describe("Bars grow up (vertical) or to the right (horizontal)"),
  sort: z
    .enum(SORTS)
    .default("none")
    .describe(
      "Order of the bars or pie slices: the table's order (none), the largest first (desc) or the smallest first (asc). The table's rows keep their order. A bar or line chart whose series are all drawn as lines keeps the table's order",
    ),
  sortBy: z
    .string()
    .min(1)
    .optional()
    .describe("Id of the series column that sort orders by (without it, the first series)"),
  crowd: z
    .enum(CROWDS)
    .default("skip")
    .describe(
      "When the category labels of a bar or line chart do not fit side by side: skip some (skip), or tilt them 45 degrees and skip some only when they still do not fit (rotate; vertical charts only). A label still too long for its room ends with an ellipsis",
    ),
  skip: z
    .enum(SKIPS)
    .default("even")
    .describe(
      "Which category labels show when some are skipped: evenly spaced, always the first and the last (even); the largest values first, by sortBy or the first series (top); or only the rows in picked (picked)",
    ),
  picked: z
    .array(z.string().min(1))
    .optional()
    .describe("Ids of the rows whose category label shows when skip is picked"),
  cardRow: z
    .string()
    .min(1)
    .optional()
    .describe("Id of the row whose values the number cards show (without it, or when it is gone, the last row)"),
  cellVisuals: z
    .record(z.string().min(1), CellVisualSchema)
    .optional()
    .describe(
      "How the table shows the cells of a column: column id → its look. Columns not written show their text. Only the table view draws them",
    ),
  labelSize: z
    .number()
    .positive()
    .optional()
    .describe(
      "Size in pixels of the category label area: its height under a vertical chart, its width beside horizontal bars. Without it, the area fits one line (tilted labels: up to 40% of the height) or, beside horizontal bars, the widest label up to 35% of the width",
    ),
})
export type ChartProps = z.infer<typeof ChartPropsSchema>
export type ChartBorder = (typeof BORDERS)[number]
// 編集のダイアログで書き換える、文字の領域の項目
export type ChartTextDraft = Pick<ChartProps, "caption" | "rule" | "body" | "captionAlign" | "bodyAlign" | "textAt">

// 編集のダイアログ。開いたステージのブックの、ページ page のチャート item の表を書き換える
export const CHART_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "data-edit",
  title: "Edit chart",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

// 置いたときの大きさと、一番小さい大きさ
export const CHART_SIZE = { w: 160, h: 96 } as const
export const CHART_MIN = { w: 120, h: 80 } as const

// 系列の色の既定（明るい地と暗い地で別の値）
const SERIES_COLORS = [
  { light: "#2a78d6", dark: "#3987e5" },
  { light: "#eb6834", dark: "#d95926" },
  { light: "#1baf7a", dark: "#199e70" },
  { light: "#eda100", dark: "#c98500" },
  { light: "#e87ba4", dark: "#d55181" },
  { light: "#008300", dark: "#008300" },
  { light: "#6250d6", dark: "#9085e9" },
  { light: "#e34948", dark: "#e66767" },
] as const

// チャートのテーマキー（プラグインが持ち、アイテムは自分のテーマキーを持たない）
export const CHART_TOKENS = [
  {
    id: kit.name("data-fill"),
    fallback: "fill",
    themeValues: { "@matomezu/base:sticky": "#fff3a6", "@matomezu/base:simple": "#ffffff" },
  }, // 地
  {
    id: kit.name("data-line"),
    value: "#cdcdd6",
    themeValues: {
      "@matomezu/base:calm": { light: "#94b9c2", dark: "#447687" },
      "@matomezu/base:letterpress": { light: "#493e34", dark: "#d9c7aa" },
      "@matomezu/base:fruit": { light: "#c3aed4", dark: "#847593" },
      "@matomezu/base:sticky": "#d9c873",
      "@matomezu/base:simple": "#262626",
      "@matomezu/base:matomezu": "#e3dbd2",
    },
  }, // 枠線と表の罫線
  {
    id: kit.name("data-text"),
    fallback: "text",
    themeValues: { "@matomezu/base:sticky": "#3b3524", "@matomezu/base:simple": "#1a1a1a" },
  }, // 文字
  {
    id: kit.name("data-radius"),
    value: "8px",
    shades: "one",
    themeValues: {
      "@matomezu/base:calm": "7px",
      "@matomezu/base:letterpress": "1px",
      "@matomezu/base:fruit": "14px",
      "@matomezu/base:sticky": "3px",
      "@matomezu/base:simple": "4px",
    },
  }, // 角の丸み
  { id: kit.name("data-empty"), value: "#a0a0ab" }, // 表の無い間の点線の枠と「No Data」の文字
  { id: kit.name("data-badge"), value: "#6b7280" }, // 色なしのバッジの塗り（文字の色を決めていない値）
  DATA_STAR_FILL, // 表の星の、塗った星
  { id: kit.name("data-star-empty"), value: "#b9b9c4" }, // 表の星の、空の星の線
  { id: kit.name("data-card-title"), fallback: "hint" }, // 数字のカードの題と、変わらない差の文字
  // グラフの系列の色（決まった順に使う。色覚の違いでも隣どうしが見分けられる並び）
  ...SERIES_COLORS.map((value, i) => ({ id: kit.name(`data-series-${i + 1}`), value })),
  { id: kit.name("data-axis"), fallback: "hint", themeValues: { "@matomezu/base:simple": "#1a1a1a" } }, // 軸と凡例の文字
  {
    id: kit.name("data-grid"),
    value: { light: "#e6e6e1", dark: "#3a3a37" },
    themeValues: {
      "@matomezu/base:sticky": "#eadc93",
      "@matomezu/base:simple": "#d9d9d9",
      "@matomezu/base:matomezu": "#efe9e1",
    },
  }, // 目盛りの線
  {
    id: kit.name("data-zero"),
    fallback: "hint",
    themeValues: { "@matomezu/base:sticky": "#8a7a4a", "@matomezu/base:simple": "#262626" },
  }, // 値 0 の線
  {
    id: kit.name("data-head-fill"),
    value: "transparent",
    themeValues: {
      "@matomezu/base:sticky": "#f7e98a",
      "@matomezu/base:simple": "#f2f2f2",
      "@matomezu/base:matomezu": "#f6f3ed",
    },
  }, // 表の見出しの行の地
  {
    id: kit.name("data-shadow"),
    value: "none",
    shades: "one",
    themeValues: {
      "@matomezu/base:calm": "drop-shadow(0 1px 2px rgba(16, 35, 55, 0.15))",
      "@matomezu/base:letterpress": "none",
      "@matomezu/base:fruit": "none",
      "@matomezu/base:sticky": "drop-shadow(0 3px 5px rgba(70, 55, 20, 0.28))",
      "@matomezu/base:matomezu": "drop-shadow(0 1px 3px rgba(90, 60, 30, 0.14))",
    },
  }, // 影（CSS の filter の値）
  { id: kit.name("data-bar-radius"), value: "4px", shades: "one" }, // 棒の先の角の丸み（根元は丸めない）
  { id: kit.name("data-line-width"), value: "2px", shades: "one" }, // 折れ線の太さ
  { id: kit.name("data-dot-size"), value: "4px", shades: "one" }, // 点の半径
  // 動き（motion.ts）: きっかけごとの長さ（0ms なら動かさない）と緩急、印ごとの動き方
  { id: kit.name("data-motion-draw"), value: "600ms", shades: "one" }, // 初めて描いたとき
  { id: kit.name("data-motion-data"), value: "600ms", shades: "one" }, // 表を入れ替えたとき
  { id: kit.name("data-motion-look"), value: "600ms", shades: "one" }, // 見た目や軸を変えたとき
  { id: kit.name("data-motion-ease"), value: "cubic-bezier(0.2, 0, 0, 1)", shades: "one" },
  { id: kit.name("data-motion-bar"), value: "grow", shades: "one" }, // grow・fade・none
  { id: kit.name("data-motion-line"), value: "draw", shades: "one" }, // draw・fade・none
  { id: kit.name("data-motion-dot"), value: "pop", shades: "one" }, // pop・fade・none
  { id: kit.name("data-motion-pie"), value: "sweep", shades: "one" }, // sweep・pop・fade・none
  { id: kit.name("data-motion-radar"), value: "grow", shades: "one" }, // grow・fade・none
] as const

export const CHART = kit.defineShape({
  id: "shape-data",
  kind: "shape",
  version: 1,
  title: "Chart",
  capabilities: ["connectable", "resizable"],
  themeProp: "theme", // 個別のテーマ（この形だけ別のテーマで描く）
  captionProp: "caption", // キャプション（変わったら見える幅まで広げる）
  captionWidth: data => captionWidthOf(data.props.caption),
  // 文字が全部は出ない所と、全部を出すのに要る大きさ（areas.ts）
  truncatedOf: (data, size) => dataTruncated(data.props, size),
  shownLinesOf: (data, size) => dataShownLines(data.props, size), // AI に見せる語の途中の折り返しが見る、本文の描いた行
  // AI に見せる描いた色（ChartItemView.module.css と同じ。表の無い間は塗らず、点線の枠は data-empty の色。外枠を描かなければ、線も塗りも無い）
  aiPaint: {
    roles: { fill: "var(--data-fill)", text: "var(--data-text)", line: "var(--data-line)" },
    vars: (data, used) =>
      tableIn(used, data.props.dataset) === NO_TABLE
        ? { "--data-fill": "transparent", "--data-line": "var(--data-empty)" }
        : data.props.border === "none"
          ? { "--data-fill": "transparent", "--data-line": "transparent" }
          : undefined,
  },
  // AI に見せる描いた軸（表に合わせて外した・選んだ物。描く所と同じ drawnAxes）
  aiDrawnProps: (data, used) => {
    const table = tableIn(used, data.props.dataset)
    return table === NO_TABLE ? undefined : drawnAxesDiff(data.props, table)
  },
  toolbox: true,
  props: ChartPropsSchema,
  size: CHART_SIZE,
  min: CHART_MIN,
  dialogs: { edit: CHART_EDIT_DIALOG.id },
  drawsFrom: data => (data.props.dataset === undefined ? [] : [data.props.dataset]),
  // 探すのは、キャプションと本文（置いた並びの項目を替えるアクションで替える）。表の列の名前とセルは、データセットのページで当たる
  search: {
    piecesOf: data => [
      { piece: "caption", text: data.props.caption, marks: "rich" as const },
      { piece: "body", text: data.props.body, marks: "rich-heads" as const },
    ],
    props: ["caption", "body"],
  },
  tokens: [],
})
