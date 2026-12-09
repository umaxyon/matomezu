// バーに並ぶ、選んだアイテムの見た目の入力Form: 文字枠=文字色と箱（塗り・枠の色・枠の太さ・外形）、吹き出し=文字色と本体の塗り・枠の色・枠の太さ・外形、線=色・太さ・点線（直線だけ矢印）、楕円・長方形=塗り・枠の色・枠の太さ、
// ブロック矢印=文字色・塗り・枠の色・枠の太さ・矢じり、模様=模様の種類・色・密度・起点の隅。
// アイテムの種類に合う物だけを出し、変えるのはコマンド slide-set（行えなければ押せない）。色は「なし」（塗りは塗らない。枠の色は枠なし）か、テーマの代表色か、好きな色
import { type ReactNode, useRef, useState } from "react"
import { type CoreCatalog, NO_OUTERMOST } from "../../../../plugin-api"
import { useActions, useCommand, useCoreCatalog, useMessages } from "../../../../plugin-api/ui"
import { OUTLINE_RULES } from "../../../base"
import {
  ColorPicker,
  NO_COLOR,
  NO_SWATCHES,
  OutlineShape,
  useOutermostOf,
  usePageTheme,
  useSwatches,
} from "../../../base/ui"
import { ARROW_HEADS } from "../block-arrow"
import { SLIDE_SET } from "../commands"
import {
  ARROW_ICON,
  DASHED_ICON,
  FILL_ICON,
  LINE_COLOR_ICON,
  OUTLINE_COLOR_ICON,
  TAIL_PIN_ICON,
  TEXT_COLOR_ICON,
  WIDTH_ICON,
} from "../icons"
import { kit } from "../kit"
import { CORNERS, type Corner, DENSITIES, PATTERN_DOTS, patternDataOf, patternFieldApplies } from "../pattern"
import {
  BLOCK_ARROW,
  CALLOUT,
  changedBox,
  ELLIPSE,
  FREE_LINE,
  MAX_STROKE_WIDTH,
  PATTERN_SHAPE,
  RECTANGLE,
  SLIDE_INK,
  SLIDE_PATTERN_INK,
  STRAIGHT_LINE,
  TEXT_BOX_FORMS,
  TEXT_FRAME,
  type TextBox,
} from "../slide"
import { DEFAULT_STROKE_WIDTH, NO_OUTLINE } from "../text-fit"
import { PatternPicker } from "./PatternPicker"
import styles from "./Selection.module.css"

// 選んだアイテム: item は種類の id、props は項目
export interface StyleSubject {
  id: string
  item: string
  props: Readonly<Record<string, unknown>>
}

// 種類ごとに並べる入力Form（出し分けの表。単体テストが見る）
export type StyleField =
  | "text-color"
  | "color"
  | "width"
  | "dashed"
  | "arrow"
  | "fill"
  | "outline"
  | "outline-width"
  | "box-fill"
  | "box-outline"
  | "box-outline-width"
  | "box-form"
  | "form"
  | "tail-fixed"
  | "arrow-heads"
  | "pattern"
  | "density"
  | "corner"

// 楕円と長方形
const FIGURE_FIELDS: readonly StyleField[] = ["fill", "outline", "outline-width"]
// 吹き出し（本体の外形の既定は角丸）
const CALLOUT_FIELDS: readonly StyleField[] = ["text-color", "fill", "outline", "outline-width", "form", "tail-fixed"]
// 文字枠（箱は項目 box の中）
const TEXT_FIELDS: readonly StyleField[] = ["text-color", "box-fill", "box-outline", "box-outline-width", "box-form"]

// 矢印（色は吹き出しの本体と同じ）
const BLOCK_ARROW_FIELDS: readonly StyleField[] = ["text-color", "fill", "outline", "outline-width", "arrow-heads"]
// 模様（密度と起点の隅は、その模様に効くときだけ出す。fieldShown）
const PATTERN_FIELDS: readonly StyleField[] = ["pattern", "color", "density", "corner"]
const FIELDS: Readonly<Record<string, readonly StyleField[]>> = {
  [TEXT_FRAME.id]: TEXT_FIELDS,
  [CALLOUT.id]: CALLOUT_FIELDS,
  [FREE_LINE.id]: ["color", "width", "dashed"],
  [STRAIGHT_LINE.id]: ["color", "width", "dashed", "arrow"],
  [ELLIPSE.id]: FIGURE_FIELDS,
  [RECTANGLE.id]: FIGURE_FIELDS,
  [BLOCK_ARROW.id]: BLOCK_ARROW_FIELDS,
  [PATTERN_SHAPE.id]: PATTERN_FIELDS,
}

export const fieldsOf = (item: string): readonly StyleField[] => FIELDS[item] ?? []

// 選んだ物の全部に効く入力Form（種類が混ざれば、どの種類にもある物だけ）
export function commonFields(items: readonly string[]): readonly StyleField[] {
  const [first, ...rest] = items
  if (first === undefined) return []
  return fieldsOf(first).filter(field => rest.every(item => fieldsOf(item).includes(field)))
}

// 複数を選んだときにバーを出すか（全部に効く入力Formがあるときだけ。無ければ、中身の空のバーは出さない）
export const showsGroupBar = (items: readonly string[]): boolean => commonFields(items).length > 0

// 選んだアイテムの入力Form。複数なら、全部に一度に効かせる（今の値は最初の物のもの）
export function StyleFields({ subjects }: { subjects: readonly StyleSubject[] }) {
  const subject = subjects[0]
  const catalog = useCoreCatalog()
  const fields = commonFields(subjects.map(s => s.item)).filter(f => subjects.every(s => fieldShown(catalog, s, f)))
  const t = useMessages(kit)
  const set = useCommand(SLIDE_SET.id)
  const outermost = useOutermostOf()
  const { continueStep } = useActions()
  const swatches = useSwatches(usePageTheme(), subject?.item === PATTERN_SHAPE.id ? SLIDE_PATTERN_INK : SLIDE_INK)
  if (!subject) return null
  const change = (props: Record<string, unknown>, continues = false) => {
    if (continues && outermost !== NO_OUTERMOST) continueStep(outermost) // 入力の途中の変更は、最初の変更の元に戻す 1 段に続ける
    set.run({ items: subjects.map(s => s.id), props })
  }
  const box = subject.props.box as TextBox | undefined
  // 箱の項目を変える: 選んだ文字枠ごとに、それぞれの箱を直す
  const changeBox = (patch: Partial<Record<keyof TextBox, unknown>>, continues = false) => {
    if (continues && outermost !== NO_OUTERMOST) continueStep(outermost)
    set.run({
      each: subjects.map(s => ({ item: s.id, props: { box: changedBox(s.props.box as TextBox | undefined, patch) } })),
    })
  }
  const str = (key: string) => (typeof subject.props[key] === "string" ? (subject.props[key] as string) : undefined)
  const num = (key: string) => (typeof subject.props[key] === "number" ? (subject.props[key] as number) : undefined)
  // 外形のボタン（now が押した形。shown でなければどれも押していない）
  const formField = (field: StyleField, now: string, shown: boolean, change: (form: TextBoxForm) => void) => (
    <span key={field} className={styles.field} title={t("Outline form")}>
      {TEXT_BOX_FORMS.map(form => (
        <button
          key={form}
          type="button"
          className={styles.button}
          aria-label={t(FORM_TITLES[form])}
          title={t(FORM_TITLES[form])}
          aria-pressed={shown && now === form}
          disabled={!set.enabled}
          onClick={() => change(form)}
        >
          <FormIcon form={form} />
        </button>
      ))}
    </span>
  )
  // outline: 枠の色。「なし」は枠なし（NO_OUTLINE）で、未設定（テーマの文字の色の枠）とは別
  const colorField = (field: StyleField, key: string, label: string, icon: ReactNode, outline = false) =>
    swatches !== NO_SWATCHES && (
      <span key={field} className={styles.field}>
        <ColorPicker
          label={label}
          icon={icon}
          value={outline ? (str(key) === NO_OUTLINE ? NO_COLOR : (str(key) ?? swatches.none)) : (str(key) ?? NO_COLOR)}
          palette={swatches.palette}
          none={swatches.none}
          disabled={!set.enabled}
          onChange={v => change({ [key]: v !== NO_COLOR ? v : outline ? NO_OUTLINE : null })}
        />
      </span>
    )
  if (fields.length === 0) return null
  return (
    <>
      <span className={styles.divider} aria-hidden="true" />
      {fields.map(field => {
        switch (field) {
          case "text-color":
            return colorField(field, "color", t("Text color"), TEXT_COLOR_ICON)
          case "color":
            return colorField(field, "color", t("Color"), LINE_COLOR_ICON)
          case "fill":
            return colorField(field, "fill", t("Fill"), FILL_ICON)
          case "outline":
            return colorField(field, "stroke", t("Outline color"), OUTLINE_COLOR_ICON, true)
          case "box-fill":
            return (
              swatches !== NO_SWATCHES && (
                <span key={field} className={styles.field}>
                  <ColorPicker
                    label={t("Fill")}
                    icon={FILL_ICON}
                    value={box?.fill ?? NO_COLOR}
                    palette={swatches.palette}
                    none={swatches.none}
                    disabled={!set.enabled}
                    onChange={v => changeBox({ fill: v !== NO_COLOR ? v : null })}
                  />
                </span>
              )
            )
          case "box-outline":
            return (
              swatches !== NO_SWATCHES && (
                <span key={field} className={styles.field}>
                  <ColorPicker
                    label={t("Outline color")}
                    icon={OUTLINE_COLOR_ICON}
                    value={!box || box.stroke === NO_OUTLINE ? NO_COLOR : (box.stroke ?? swatches.none)}
                    palette={swatches.palette}
                    none={swatches.none}
                    disabled={!set.enabled}
                    onChange={v => changeBox({ stroke: v !== NO_COLOR ? v : NO_OUTLINE })}
                  />
                </span>
              )
            )
          case "box-outline-width":
            return (
              <WidthField
                key={field}
                label={t("Width")}
                value={box?.width ?? DEFAULT_STROKE_WIDTH}
                zero
                disabled={!set.enabled}
                onCommit={(n, continues) => changeBox({ width: n }, continues)}
              />
            )
          case "box-form":
            return formField(field, box?.form ?? "rect", box !== undefined, form =>
              changeBox({ form: form === "rect" ? null : form }),
            )
          case "form":
            return formField(field, str("form") ?? "rounded", true, form =>
              change({ form: form === "rounded" ? null : form }),
            )
          case "width":
            return (
              <WidthField
                key={field}
                label={t("Width")}
                value={num("width") ?? DEFAULT_STROKE_WIDTH}
                zero={false}
                disabled={!set.enabled}
                onCommit={(n, continues) => change({ width: n }, continues)}
              />
            )
          case "outline-width":
            return (
              <WidthField
                key={field}
                label={t("Width")}
                value={num("width") ?? DEFAULT_STROKE_WIDTH}
                zero
                disabled={!set.enabled}
                onCommit={(n, continues) => change({ width: n }, continues)}
              />
            )
          case "dashed":
            return (
              <button
                key={field}
                type="button"
                className={styles.button}
                aria-label={t("Dashed")}
                title={t("Dashed")}
                aria-pressed={str("dash") === "dashed"}
                disabled={!set.enabled}
                onClick={() => change({ dash: str("dash") === "dashed" ? null : "dashed" })}
              >
                {DASHED_ICON}
              </button>
            )
          case "arrow":
            return (
              <button
                key={field}
                type="button"
                className={styles.button}
                aria-label={t("Arrow")}
                title={t("Arrow")}
                aria-pressed={str("endHead") === "arrow"}
                disabled={!set.enabled}
                onClick={() => change({ endHead: str("endHead") === "arrow" ? null : "arrow" })}
              >
                {ARROW_ICON}
              </button>
            )
          case "arrow-heads":
            return (
              <span key={field} className={styles.field} title={t("Arrowheads")}>
                {ARROW_HEADS.map(heads => (
                  <button
                    key={heads}
                    type="button"
                    className={styles.button}
                    aria-label={t(HEADS_TITLES[heads])}
                    title={t(HEADS_TITLES[heads])}
                    aria-pressed={(str("heads") ?? "tip") === heads}
                    disabled={!set.enabled}
                    onClick={() => change({ heads: heads === "tip" ? null : heads })}
                  >
                    {HEADS_MARKS[heads]}
                  </button>
                ))}
              </span>
            )
          case "tail-fixed":
            return (
              <button
                key={field}
                type="button"
                className={styles.button}
                aria-label={t("Fix the callout's tail")}
                title={t("Fix the callout's tail")}
                aria-pressed={subject.props.tailFixed === true}
                disabled={!set.enabled}
                onClick={() => change({ tailFixed: subject.props.tailFixed === true ? null : true })}
              >
                {TAIL_PIN_ICON}
              </button>
            )
          case "pattern":
            return (
              <span key={field} className={styles.field}>
                <PatternPicker
                  catalog={catalog}
                  pattern={str("pattern")}
                  disabled={!set.enabled}
                  onPick={id => change({ pattern: id === PATTERN_DOTS.id ? null : id })}
                />
              </span>
            )
          case "density":
            return (
              <span key={field} className={styles.field} title={t("Density")}>
                {DENSITIES.map(d => (
                  <button
                    key={d}
                    type="button"
                    className={styles.button}
                    aria-label={t(DENSITY_TITLES[d])}
                    title={t(DENSITY_TITLES[d])}
                    aria-pressed={(str("density") ?? "normal") === d}
                    disabled={!set.enabled}
                    onClick={() => change({ density: d === "normal" ? null : d })}
                  >
                    {t(DENSITY_TITLES[d])}
                  </button>
                ))}
              </span>
            )
          case "corner":
            return (
              <span key={field} className={styles.field} title={t("Starting corner")}>
                {CORNERS.map(c => (
                  <button
                    key={c}
                    type="button"
                    className={styles.button}
                    aria-label={t(CORNER_TITLES[c])}
                    title={t(CORNER_TITLES[c])}
                    aria-pressed={(str("corner") ?? "bottom-right") === c}
                    disabled={!set.enabled}
                    onClick={() => change({ corner: c === "bottom-right" ? null : c })}
                  >
                    <CornerIcon corner={c} />
                  </button>
                ))}
              </span>
            )
          default:
            return null
        }
      })}
    </>
  )
}

type TextBoxForm = (typeof TEXT_BOX_FORMS)[number]

// 選んだ物 subject に、入力Form field を出すか: 模様の密度と起点の隅は、その模様に効くときだけ（知らない模様には出さない）
const fieldShown = (catalog: CoreCatalog, subject: StyleSubject, field: StyleField): boolean => {
  if (subject.item !== PATTERN_SHAPE.id || (field !== "density" && field !== "corner")) return true
  const pattern = subject.props.pattern
  const data = patternDataOf(catalog, typeof pattern === "string" ? pattern : undefined)
  return data !== undefined && patternFieldApplies(data, field)
}

// 密度と起点の隅の名前
const DENSITY_TITLES = { sparse: "Sparse", normal: "Normal", dense: "Dense" } as const
const CORNER_TITLES = {
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
} as const

// 起点の隅のボタンの絵: 枠の、その隅に点
function CornerIcon({ corner }: { corner: Corner }) {
  const x = corner.endsWith("right") ? 15 : 5
  const y = corner.startsWith("bottom") ? 15 : 5
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="2" y="2" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1" />
      <circle cx={x} cy={y} r="2.5" fill="currentColor" />
    </svg>
  )
}

// 矢じりの切り替えの名前と、ボタンの印
const HEADS_TITLES = {
  tip: "Arrowhead at the tip",
  base: "Arrowhead at the base",
  both: "Arrowheads at both ends",
} as const
const HEADS_MARKS = { tip: "→", base: "←", both: "↔" } as const

// 箱の外形の名前と、ボタンの絵（base の外形の表で描く）
const FORM_TITLES = { rect: "Rectangle", rounded: "Rounded" } as const

function FormIcon({ form }: { form: TextBoxForm }) {
  return (
    <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true">
      <g transform="translate(1 1)" fill="none" stroke="currentColor" strokeWidth="1.5">
        <OutlineShape outline={OUTLINE_RULES[form].outline({ w: 20, h: 12 }, 4)} />
      </g>
    </svg>
  )
}

// 太さの数字の入力。決める（Enter か外へ出る）と変える。数字でない・範囲の外なら元に戻す
function WidthField({
  label,
  value,
  zero,
  disabled,
  onCommit,
}: {
  label: string
  value: number
  zero: boolean // 0 を入れてよい（楕円・長方形の枠なし）。線は 0 より大きい数だけ（項目の決まり）
  disabled: boolean
  onCommit: (n: number, continues: boolean) => void // continues: 同じ入力の中の 2 回目以降（元に戻す 1 段に続ける）
}) {
  const [text, setText] = useState(String(value))
  const started = useRef(false) // この入力で、もう 1 回変えたか
  const valid = (s: string): number | null => {
    const n = Number(s)
    return s.trim() === "" || !Number.isFinite(n) || (zero ? n < 0 : n <= 0) || n > MAX_STROKE_WIDTH ? null : n
  }
  const apply = (n: number) => {
    if (n === value) return
    onCommit(n, started.current)
    started.current = true
  }
  const commit = () => {
    started.current = false
    const n = valid(text)
    if (n === null) setText(String(value))
    else apply(n)
  }
  return (
    <label className={styles.numberField} title={label}>
      {WIDTH_ICON}
      <input
        aria-label={label}
        type="number"
        min={zero ? 0 : undefined}
        max={MAX_STROKE_WIDTH}
        step={1}
        value={text}
        disabled={disabled}
        onChange={e => {
          setText(e.target.value)
          const n = valid(e.target.value)
          if (n !== null) apply(n) // 入力の途中でも、数として読めれば見た目に反映する
        }}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur()
        }}
      />
    </label>
  )
}
