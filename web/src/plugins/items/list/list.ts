// リスト: キャプションの見出しの下に、行を上から順に並べる枠。行は箱と同じくキャプション・区切り線・本文を持ち、リストの中にだけある（紙に直には置けない）。
// データは枠が中身（children）を持つ形で、行の並びは children の順（内包と同じ形で、並べ方だけが違う）。
// リストは自分のテーマ（theme）と色（color）を持ち、行はリストに従う。チェックリスト（checklist）なら行の左にチェックの印を出し、行の checked で持つ
// （チェックリストをやめると、行の checked は消える）。チェックリストでは、チェック済みの行を薄く描く（checkedGray）、先頭か最後に寄せて見せる（checkedOrder）ことができる。
// 行の色分け（zebra）なら 1 行おきに地の色を少し変える。行がリストの高さを超えたら、リストの中でスクロールする。
// 描くテーマキーは、リストのテーマキー（list-*）だけ。塗り・文字・線・角・影は箱のテーマキーと同じ既定の値で（テーマは箱と同じ見た目にするなら両方を上書きする）、
// 見出しの帯・台紙・行の付箋のテーマキーは色を混ぜる割合などの値。台紙はリストの塗りから作り、行のカードはリストの塗り。色（color）を当てると台紙と見出しがその色になり、行のカードはテーマの地のまま（paint.ts）。
// テーマは大きさを変えないので、どのテーマでも行の高さと折り返しは同じ。
// 置くときは追加のダイアログ（list-add）、設定は編集のダイアログ（list-edit）。行は行の追加（row-add）・編集（row-edit）のダイアログで中身を決める
import { z } from "zod"
import type { ShapeAddArgs, ShapeEditArgs } from "../../../plugin-api"
import { SHOWN_KINDS } from "../../../plugin-api"
import { AlignSchema, ColorSchema, captionBodyLabel, ownedPiece, richText, textProps } from "../../base"
import { kit } from "./kit"
import { LIST_MOUNT, listPaintVars } from "./paint"
import {
  LIST_MIN,
  LIST_SIZE,
  listCaptionWidth,
  listFitHeight,
  listShownLines,
  listTruncated,
  MAX_ROW_LINES,
  placedListWidth,
} from "./size"

// 行の項目（箱の項目と同じ並びに、チェックの印）
export const RowPropsSchema = z.strictObject({
  ...textProps("left", true),
  checked: z.boolean().optional(), // チェックが入っているか（チェックリストのときだけ）
  lines: z.number().int().min(0).max(MAX_ROW_LINES).optional(), // 本文を見せる行数（無ければリストでそろえる。size.ts）
})
export type RowProps = z.infer<typeof RowPropsSchema>

// リストの行
export const ROW_ITEM = "list.row" as const
const ListRowSchema = z.strictObject({ id: z.string().min(1), item: z.literal(ROW_ITEM), props: RowPropsSchema })
export type ListRow = z.infer<typeof ListRowSchema>

// リストの行の並びのキーの範囲（行を押すと行の並びに焦点が入り、選んだ行へのキーはここで受ける）
export const LIST_ROWS_KEY_SCOPE = kit.defineKeyScope({ id: "rows", title: "List", commandsFrom: "stage" })
export const LIST_ROWS_SCOPE = LIST_ROWS_KEY_SCOPE.id

// リストの塗りのテーマキー（行のカードの地。色の見本の「なし」もこの色）
export const LIST_FILL = {
  id: kit.name("list-fill"),
  fallback: "fill",
  themeValues: { "@matomezu/base:sticky": "#fff3a6", "@matomezu/base:simple": "#ffffff" },
} as const

// リストの追加のダイアログ。開いたステージのブックの、ページ page の at（紙の上の左上）に置く
export const LIST_ADD_DIALOG = kit.defineDialogWith<ShapeAddArgs>()({
  id: "list-add",
  title: "Add list",
  content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
})
// リストの設定のダイアログ
export const LIST_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "list-edit",
  title: "Edit list",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

// チェックリストでないリストの行から、チェックの状態を消す（チェックリストをやめたとき）
function settleChecks<L extends { props: { checklist: boolean }; children?: ListRow[] }>(list: L): L {
  const rows = list.children ?? []
  if (list.props.checklist || !rows.some(r => r.props.checked !== undefined)) return list
  const children = rows.map(r => {
    const { checked: _, ...props } = r.props
    return { ...r, props: props as RowProps }
  })
  return { ...list, children }
}

// 大きさは w・h（無ければキャプションの幅と、行 3 つぶんの空きの高さ）。中身は行（children の順）。
// 項目を変えたら、チェックリストでなくなったリストの行からチェックを消す
export const LIST = kit.defineShape({
  id: "shape-list",
  kind: "shape",
  version: 1,
  title: "List",
  capabilities: ["connectable", "resizable", "@matomezu/slide:on-slide", "@matomezu/slide:scales"], // スライドの並び（スライドと背景）にも置け、中身ごと拡大して描ける（高さは中身に合わせ、幅だけを変える）
  themeProp: "theme", // 個別のテーマ（この形だけ別のテーマで描く）
  captionProp: "caption", // キャプション（変わったら見える幅まで広げる）
  toolbox: true,
  content: { children: z.array(ListRowSchema) },
  min: LIST_MIN,
  // スライドの並びに置いたリスト（拡大率を持つ）は、高さを中身に合わせる（幅だけを変える）。紙の上のリストは w・h のまま（行が入らなければスクロール）
  sizeOf: list => {
    const w = list.w ?? placedListWidth(list.props.caption)
    if (list.scale === undefined) return { w, h: list.h ?? LIST_SIZE.h }
    return { w, h: listFitHeight(list.children ?? [], w, list.props) }
  },
  stretch: { slide: "width" },
  captionWidth: list => listCaptionWidth(list.props.caption),
  // 文字が全部は出ない所と、キャプションを全部出すのに要る幅（size.ts）
  truncatedOf: (list, size) => listTruncated(list, size),
  shownLinesOf: (list, size) => listShownLines(list, size), // AI に見せる語の途中の折り返しが見る、行の本文の描いた行
  // AI に見せる描いた色（塗りは台紙。ビューの CSS と同じ変数で、台紙の色は paint.ts）
  aiPaint: {
    roles: { fill: LIST_MOUNT, text: "var(--list-text)", line: "var(--list-frame-line)" },
    vars: list => listPaintVars(list.props.color),
  },
  // 行の名前は、行のキャプションか本文の最初の行（base の labelOf。リストそのものはキャプション）
  labelOf: (list, id) => {
    const row = list.children?.find(r => r.id === id)
    return row ? captionBodyLabel(row.props) : list.props.caption
  },
  // リストの文字は、キャプションと、行ごとのキャプションと本文（base の検索。base の textOf もこれから作る）。キャプションは項目の値として替え、行は row-update の searchReplace で替える
  search: {
    piecesOf: list => [
      { piece: "caption", text: list.props.caption, marks: "rich" as const },
      ...(list.children ?? []).flatMap(r => [
        { piece: ownedPiece(r.id, "caption"), text: r.props.caption, marks: "rich" as const },
        { piece: ownedPiece(r.id, "body"), text: r.props.body, marks: "rich-heads" as const },
      ]),
    ],
    props: ["caption"],
  },
  settle: settleChecks,
  dialogs: { add: LIST_ADD_DIALOG.id, edit: LIST_EDIT_DIALOG.id },
  props: z
    .strictObject({
      caption: richText("Caption, one line drawn in bold.", "rich").default(""),
      captionAlign: AlignSchema.default("center"), // 見出しのキャプションの寄せ（箱と同じ）
      theme: z.string().min(1).optional(), // リストに当てるテーマの id（無ければページのテーマ）
      color: ColorSchema.optional(), // 塗りの色（箱と同じ）
      checklist: z.boolean().default(false), // 行の左にチェックの印を出す
      zebra: z.boolean().default(false), // 1 行おきに地の色を少し変える
      checkedGray: z.boolean().default(false), // チェックリストで、チェック済みの行を薄く描く
      checkedOrder: z.enum(["none", "first", "last"]).default("none"), // チェックリストで、チェック済みの行を先頭か最後に寄せて見せる（データの順は変えない）
      rowStyle: z.enum(["card", "rules"]).default("card"), // 行の見せ方: 台紙の上に行のカードを並べる（card）か、台紙もカードも無く行を線で区切る（rules。スライド向き）
      addButton: z.boolean().default(true), // 行の並びの下に、行を足す「＋」を出す（行が 0 のリストには切っていても出す）
    })
    .describe(
      `A list starts empty, 240 wide at the least, and scrolls when its rows do not fit; on a slide (a page's slide or background) it is drawn enlarged, takes w only and grows down to fit its rows. Add rows with ${kit.name("row-add")}. rowStyle: card draws each row as a card on a mount, rules draws no mount nor cards and divides the rows with lines`,
    ),
  size: LIST_SIZE,
  tokens: [
    LIST_FILL,
    {
      id: "list-text",
      fallback: "text",
      themeValues: { "@matomezu/base:sticky": "#3b3524", "@matomezu/base:simple": "#1a1a1a" },
    }, // 文字（チェックの印も）
    {
      id: "list-line",
      value: "#cdcdd6",
      themeValues: {
        "@matomezu/base:calm": { light: "#94b9c2", dark: "#447687" },
        "@matomezu/base:letterpress": { light: "#493e34", dark: "#d9c7aa" },
        "@matomezu/base:fruit": { light: "#c3aed4", dark: "#847593" },
        "@matomezu/base:sticky": "#d9c873",
        "@matomezu/base:simple": "#262626",
        "@matomezu/base:matomezu": "#e3dbd2",
      },
    }, // 区切り線と行のカードの縁の線の色
    {
      id: "list-radius",
      value: "8px",
      shades: "one",
      themeValues: {
        "@matomezu/base:calm": "7px",
        "@matomezu/base:letterpress": "1px",
        "@matomezu/base:fruit": "14px",
        "@matomezu/base:sticky": "3px",
        "@matomezu/base:simple": "4px",
      },
    }, // リストの角の丸み
    {
      id: "list-shadow",
      value: "none",
      shades: "one",
      themeValues: {
        "@matomezu/base:calm": "drop-shadow(0 1px 2px rgba(16, 35, 55, 0.15))",
        "@matomezu/base:letterpress": "none",
        "@matomezu/base:fruit": "none",
        "@matomezu/base:sticky": "drop-shadow(0 3px 5px rgba(70, 55, 20, 0.28))",
        "@matomezu/base:simple": "none",
        "@matomezu/base:matomezu": "drop-shadow(0 1px 3px rgba(90, 60, 30, 0.14))",
      },
    }, // リストの影（CSS の filter の値）
    {
      id: "list-frame-line",
      value: "#cdcdd6",
      themeValues: {
        "@matomezu/base:calm": { light: "#94b9c2", dark: "#447687" },
        "@matomezu/base:letterpress": { light: "#493e34", dark: "#d9c7aa" },
        "@matomezu/base:fruit": "transparent",
        "@matomezu/base:sticky": "#b9ad8f",
        "@matomezu/base:simple": "#262626",
        "@matomezu/base:matomezu": "#e3dbd2",
      },
    }, // リストの外枠の線
    {
      id: "list-mount-tint",
      value: "#000000",
      themeValues: { "@matomezu/base:sticky": "#e7e0cf", "@matomezu/base:matomezu": "#a84b28" },
    }, // 台紙（リストの地）に混ぜる色
    {
      id: "list-mount-mix",
      value: "0%",
      shades: "one",
      themeValues: { "@matomezu/base:sticky": "88%", "@matomezu/base:simple": "3%", "@matomezu/base:matomezu": "6%" },
    }, // 台紙に混ぜる割合（行のカードとの差）
    {
      id: "list-accent",
      value: "#2d5aa0",
      themeValues: {
        "@matomezu/base:calm": "var(--theme-accent)",
        "@matomezu/base:letterpress": "var(--theme-accent)",
        "@matomezu/base:fruit": "var(--theme-accent)",
        "@matomezu/base:simple": "#262626",
        "@matomezu/base:matomezu": "#a84b28",
        "@matomezu/base:sticky": "#8a6d1f",
      },
    }, // 行の見せ方が罫線（rules）のときの、見出しの字と下の太線の色（色を当てていれば、その色）
    { id: "list-head-tint", value: "#000000", themeValues: { "@matomezu/base:simple": "#262626" } }, // 見出しの帯に混ぜる色
    { id: "list-head-mix", value: "0%", shades: "one", themeValues: { "@matomezu/base:simple": "100%" } }, // 見出しの帯に混ぜる割合（0% なら帯なしで、台紙の上の文字）
    { id: "list-head-ink", value: "0%", shades: "one", themeValues: { "@matomezu/base:simple": "100%" } }, // 見出しの文字を白に寄せる割合（濃い帯の上の白い文字）
    {
      id: "list-card-radius",
      value: "0px",
      shades: "one",
      themeValues: { "@matomezu/base:sticky": "2px", "@matomezu/base:simple": "2px", "@matomezu/base:matomezu": "8px" },
    }, // 行のカードの角の丸み
    {
      id: "list-card-shadow",
      value: "none",
      shades: "one",
      themeValues: {
        "@matomezu/base:sticky": "drop-shadow(0 2px 3px rgba(70, 55, 20, 0.25))",
        "@matomezu/base:simple": "none",
        "@matomezu/base:matomezu": "drop-shadow(0 1px 3px rgba(90, 60, 30, 0.14))",
      },
    }, // 行のカードの影（CSS の filter の値）
    { id: "list-card-fold", value: "0px", shades: "one", themeValues: { "@matomezu/base:sticky": "10px" } }, // 行のカードの右上の折り返しの大きさ
    { id: "list-card-line", value: "0%", shades: "one", themeValues: { "@matomezu/base:simple": "100%" } }, // 行のカードの縁の線の濃さ（線の色の割合。0% なら線なし）
    {
      id: "list-divider",
      value: "100%",
      shades: "one",
      themeValues: { "@matomezu/base:sticky": "0%", "@matomezu/base:simple": "0%", "@matomezu/base:matomezu": "0%" },
    }, // 見出しの下と行の間に引く区切り線の濃さ（線の色の割合。0% なら線なし）。標準は線で区切る平らな行、ほかのテーマはカードを並べる
  ],
})

// 行の追加のダイアログ（リスト list の最後に足す。before があればその行の前に足す）
export const ROW_ADD_DIALOG = kit.defineDialogWith<{ page: string; list: string; before?: string }>()({
  id: "row-add",
  title: "Add row",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.list, page: a.page }),
})
// 行の編集のダイアログ
export const ROW_EDIT_DIALOG = kit.defineDialogWith<{ page: string; list: string; row: string }>()({
  id: "row-edit",
  title: "Edit row",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.row, page: a.page }),
  edits: a => [a.row],
})
// 行の右クリックのメニュー（このプラグインの ui で core/catalog.ts に書き足す）
export const ROW_CONTEXT = kit.name("row-context")
