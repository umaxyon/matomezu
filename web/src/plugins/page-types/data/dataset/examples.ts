// データセットの作例: ほかのタイプの作例のグラフが描くのに使う表（図面の「案を比べて選ぶ」「数字を見て相談する」が id で指す）。
// 列と行の id は、指すグラフが列を素の id で名指すので、読める決まった値にする
import type { ExampleDef } from "../../../base"
import { kit } from "../kit"
import type { DATA_MESSAGES } from "../messages"

type Key = keyof typeof DATA_MESSAGES
type Cell = string | number

// 表 1 つ: 1 列目は文字、あとの列は数か文字。cells の文字は言語ごとの文言の名前、数はそのまま
const table = (
  t: (key: Key) => string,
  columns: readonly { id: string; name: Key; type: "text" | "number" }[],
  rows: readonly { id: string; cells: readonly (Key | number)[] }[],
) => ({
  paper: "@matomezu/base:a4",
  orientation: "portrait" as const,
  table: {
    columns: columns.map(c => ({ id: c.id, name: t(c.name), type: c.type })),
    rows: rows.map(r => ({ id: r.id, cells: r.cells.map((c): Cell => (typeof c === "number" ? c : t(c))) })),
  },
})

// 案の評価: 見る点ごとに、3 つの案を 1〜5 で付けた表（レーダーチャートが案を系列にして描く）
export const OPTION_SCORES_EXAMPLE: ExampleDef = {
  id: kit.name("option-scores"),
  title: kit.message("Scores of the options"),
  whenToUse: kit.message("The table the radar chart of “Compare options and choose” uses"),
  aiDescription:
    "A dataset with a text column of the points to look at and one number column per option (scores from 1 to 5): the radar chart of an example drawing draws each option as a series.",
  content: t => {
    const m = (key: Key) => t(kit.message(key))
    return table(
      m,
      [
        { id: "point", name: "Point", type: "text" },
        { id: "option-a", name: "Option A: build it ourselves", type: "number" },
        { id: "option-b", name: "Option B: use a product", type: "number" },
        { id: "option-c", name: "Option C: hire a company", type: "number" },
      ],
      [
        { id: "cost", cells: ["Cost", 2, 4, 3] },
        { id: "speed", cells: ["Speed", 2, 5, 3] },
        { id: "freedom", cells: ["Freedom", 5, 2, 4] },
        { id: "upkeep", cells: ["Ease of upkeep", 3, 4, 2] },
        { id: "safety", cells: ["Peace of mind", 3, 4, 3] },
      ],
    )
  },
}

// 問い合わせの月ごとの数: 月ごとの件数・返答までの時間・未対応（数字のカードが最後の月を前の月と比べて描く）
export const INQUIRIES_BY_MONTH_EXAMPLE: ExampleDef = {
  id: kit.name("inquiries-by-month"),
  title: kit.message("Inquiries by month"),
  whenToUse: kit.message("The table the number cards of “Talk it over with numbers” use"),
  aiDescription:
    "A dataset with a text column of months and number columns (inquiries received, hours until the answer, still open): the number cards of an example drawing show the last month against the month before.",
  content: t => {
    const m = (key: Key) => t(kit.message(key))
    return table(
      m,
      [
        { id: "month", name: "Month", type: "text" },
        { id: "received", name: "Received", type: "number" },
        { id: "hours", name: "Hours until the answer", type: "number" },
        { id: "open", name: "Still open", type: "number" },
      ],
      [
        { id: "sep", cells: ["September", 120, 5.2, 4] },
        { id: "oct", cells: ["October", 134, 4.6, 6] },
        { id: "nov", cells: ["November", 158, 3.8, 9] },
      ],
    )
  },
}

// 未対応の問い合わせ: 件名・担当・状態・経った日数（表の見せ方が、状態の文字に色のバッジを付けて描く）
export const OPEN_INQUIRIES_EXAMPLE: ExampleDef = {
  id: kit.name("open-inquiries"),
  title: kit.message("Open inquiries"),
  whenToUse: kit.message("The table the table view of “Talk it over with numbers” uses"),
  aiDescription:
    "A dataset of open inquiries with text columns (subject, who handles it, state) and a number column of the days passed: the table view of an example drawing shows it, with a colored badge for each state.",
  content: t => {
    const m = (key: Key) => t(kit.message(key))
    return table(
      m,
      [
        { id: "subject", name: "Subject", type: "text" },
        { id: "handler", name: "Handled by", type: "text" },
        { id: "state", name: "State", type: "text" },
        { id: "days", name: "Days passed", type: "number" },
      ],
      [
        { id: "login", cells: ["Cannot log in", "Sato", "Late", 6] },
        { id: "invoice", cells: ["Name on the invoice", "Tanaka", "Late", 5] },
        { id: "csv", cells: ["Garbled CSV", "Sato", "In progress", 2] },
        { id: "notice", cells: ["Notices do not arrive", "Suzuki", "In progress", 1] },
        { id: "slow", cells: ["Slow screens", "Tanaka", "Looking into it", 1] },
      ],
    )
  },
}
