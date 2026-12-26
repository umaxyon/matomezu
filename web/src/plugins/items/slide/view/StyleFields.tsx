// バーに並ぶ、選んだアイテムの見た目の入力Form: 文字枠=文字色・横の寄せ・縦の位置と箱（塗り・枠の色・枠の太さ・外形）、吹き出し=文字色・横の寄せ・縦の位置と本体の塗り・枠の色・枠の太さ・外形、線=色・太さ・点線（直線だけ矢印）、楕円・長方形=塗り・枠の色・枠の太さ、
// ブロック矢印=文字色・塗り・枠の色・枠の太さ・矢じり、模様=模様の種類・色・起点の隅（間隔は図の上のつまみで変える）。
// アイテムの種類に合う物だけを出し、変えるのはコマンド slide-setか、文字枠の箱なら slide-set-box（行えなければ押せない）。色は「なし」（塗りは塗らない。枠の色は枠なし）か、テーマの代表色か、好きな色
import { type ReactNode, useRef } from "react"
import { type CoreCatalog, type MessageKey, NO_OUTERMOST } from "../../../../plugin-api"
import { useActions, useCommand, useCoreCatalog, useMessages } from "../../../../plugin-api/ui"
import { OUTLINE_RULES } from "../../../base"
import {
  ColorPicker,
  NO_COLOR,
  NO_SWATCHES,
  NOT_A_NUMBER,
  NumberInput,
  OutlineShape,
  StandBarButton,
  StandBarChoice,
  type StandBarChoiceLook,
  StandBarDivider,
  useOutermostOf,
  usePageTheme,
  useSwatches,
} from "../../../base/ui"
import { ARROW_HEADS } from "../block-arrow"
import { SLIDE_SET, SLIDE_SET_BOX } from "../commands"
import {
  ARROW_ICON,
  DASHED_ICON,
  FILL_ICON,
  LINE_COLOR_ICON,
  OUTLINE_COLOR_ICON,
  TAIL_PIN_ICON,
  TEXT_ALIGN_ICONS,
  TEXT_COLOR_ICON,
  TEXT_VALIGN_ICONS,
  WIDTH_ICON,
} from "../icons"
import { inkOf, type StyleField, styleFieldsOf } from "../item-rules"
import { kit } from "../kit"
import { CORNERS, type Corner, PATTERN_DOTS, patternDataOf, patternFieldApplies } from "../pattern"
import { ALIGNS, alignOf, MAX_STROKE_WIDTH, TEXT_BOX_FORMS, type TextBox, VALIGNS, vAlignOf } from "../props"
import { CURVE, SLIDE_INK } from "../slide"
import { DEFAULT_STROKE_WIDTH, NO_OUTLINE } from "../text-fit"
import { PatternPicker } from "./PatternPicker"
import styles from "./Selection.module.css"

// 選んだアイテム: item は種類の id、props は項目
export interface StyleSubject {
  id: string
  item: string
  props: Readonly<Record<string, unknown>>
}

// 選んだ物の全部に効く入力Form（種類が混ざれば、どの種類にもある物だけ）
export function commonFields(catalog: CoreCatalog, items: readonly string[]): readonly StyleField[] {
  const [first, ...rest] = items
  if (first === undefined) return []
  return styleFieldsOf(catalog, first).filter(field => rest.every(item => styleFieldsOf(catalog, item).includes(field)))
}

// 複数を選んだときにバーを出すか（全部に効く入力Formがあるときだけ。無ければ、中身の空のバーは出さない）
export const showsGroupBar = (catalog: CoreCatalog, items: readonly string[]): boolean =>
  commonFields(catalog, items).length > 0

// 選んだアイテムの入力Form。複数なら、全部に一度に効かせる（今の値は最初の物のもの）
export function StyleFields({ subjects }: { subjects: readonly StyleSubject[] }) {
  const subject = subjects[0]
  const catalog = useCoreCatalog()
  const fields = commonFields(
    catalog,
    subjects.map(s => s.item),
  ).filter(f => subjects.every(s => fieldShown(catalog, s, f)))
  const t = useMessages(kit)
  const set = useCommand(SLIDE_SET.id)
  const setBox = useCommand(SLIDE_SET_BOX.id)
  const outermost = useOutermostOf()
  const { continueStep } = useActions()
  const swatches = useSwatches(usePageTheme(), subject ? inkOf(catalog, subject.item, SLIDE_INK) : SLIDE_INK)
  if (!subject) return null
  const change = (props: Record<string, unknown>, continues = false) => {
    if (continues && outermost !== NO_OUTERMOST) continueStep(outermost) // 入力の途中の変更は、最初の変更の元に戻す 1 段に続ける
    set.run({ items: subjects.map(s => s.id), props })
  }
  const box = subject.props.box as TextBox | undefined
  // 箱の項目を変える: 選んだ文字枠ごとに、それぞれの箱を直す（null は箱を外す）
  const changeBox = (patch: Partial<Record<keyof TextBox, unknown>> | null, continues = false) => {
    if (continues && outermost !== NO_OUTERMOST) continueStep(outermost)
    setBox.run({ items: subjects.map(s => s.id), patch })
  }
  const str = (key: string) => (typeof subject.props[key] === "string" ? (subject.props[key] as string) : undefined)
  const num = (key: string) => (typeof subject.props[key] === "number" ? (subject.props[key] as number) : undefined)
  // 外形のボタン（now が押した形。shown でなければどれも押していない）
  const formField = (
    field: StyleField,
    now: string,
    shown: boolean,
    enabled: boolean,
    change: (form: TextBoxForm) => void,
  ) => (
    <span key={field} className={styles.field} title={t("Outline form")}>
      {TEXT_BOX_FORMS.map(form => (
        <StandBarButton
          key={form}
          aria-label={t(FORM_TITLES[form])}
          title={t(FORM_TITLES[form])}
          aria-pressed={shown && now === form}
          disabled={!enabled}
          onClick={() => change(form)}
        >
          <FormIcon form={form} />
        </StandBarButton>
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
      <StandBarDivider />
      {fields.map(field => {
        switch (field) {
          case "text-color":
            return colorField(field, "color", t("Text color"), TEXT_COLOR_ICON)
          case "text-align":
            return (
              <StandBarChoice
                key={field}
                label={t("Horizontal align")}
                value={alignOf(subject.props.align)}
                options={ALIGNS}
                look={choiceLook(t, {
                  left: { label: kit.message("Left"), icon: TEXT_ALIGN_ICONS.left },
                  center: { label: kit.message("Center"), icon: TEXT_ALIGN_ICONS.center },
                  right: { label: kit.message("Right"), icon: TEXT_ALIGN_ICONS.right },
                })}
                disabled={!set.enabled}
                onChoose={v => change({ align: v === "left" ? null : v })}
              />
            )
          case "text-v-align":
            return (
              <StandBarChoice
                key={field}
                label={t("Vertical position")}
                value={vAlignOf(subject.props.vAlign)}
                options={VALIGNS}
                look={choiceLook(t, {
                  top: { label: kit.message("Top"), icon: TEXT_VALIGN_ICONS.top },
                  middle: { label: kit.message("Middle"), icon: TEXT_VALIGN_ICONS.middle },
                  bottom: { label: kit.message("Bottom"), icon: TEXT_VALIGN_ICONS.bottom },
                })}
                disabled={!set.enabled}
                onChoose={v => change({ vAlign: v === "top" ? null : v })}
              />
            )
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
                    disabled={!setBox.enabled}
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
                    disabled={!setBox.enabled}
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
                disabled={!setBox.enabled}
                onCommit={(n, continues) => changeBox({ width: n }, continues)}
              />
            )
          case "box-form":
            // 押してある外形をもう一度押すと、箱を外す
            return formField(field, box?.form ?? "rect", box !== undefined, setBox.enabled, form =>
              changeBox(box && (box.form ?? "rect") === form ? null : { form: form === "rect" ? null : form }),
            )
          case "form":
            return formField(field, str("form") ?? "rounded", true, set.enabled, form =>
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
              <StandBarButton
                key={field}
                aria-label={t("Dashed")}
                title={t("Dashed")}
                aria-pressed={str("dash") === "dashed"}
                disabled={!set.enabled}
                onClick={() => change({ dash: str("dash") === "dashed" ? null : "dashed" })}
              >
                {DASHED_ICON}
              </StandBarButton>
            )
          case "arrow":
            return (
              <StandBarButton
                key={field}
                aria-label={t("Arrow")}
                title={t("Arrow")}
                aria-pressed={str("endHead") === "arrow"}
                disabled={!set.enabled}
                onClick={() => change({ endHead: str("endHead") === "arrow" ? null : "arrow" })}
              >
                {ARROW_ICON}
              </StandBarButton>
            )
          case "arrow-heads":
            return (
              <span key={field} className={styles.field} title={t("Arrowheads")}>
                {ARROW_HEADS.map(heads => (
                  <StandBarButton
                    key={heads}
                    aria-label={t(HEADS_TITLES[heads])}
                    title={t(HEADS_TITLES[heads])}
                    aria-pressed={(str("heads") ?? "tip") === heads}
                    disabled={!set.enabled}
                    onClick={() => change({ heads: heads === "tip" ? null : heads })}
                  >
                    {HEADS_MARKS[heads]}
                  </StandBarButton>
                ))}
              </span>
            )
          case "tail-fixed":
            return (
              <StandBarButton
                key={field}
                aria-label={t("Fix the callout's tail")}
                title={t("Fix the callout's tail")}
                aria-pressed={subject.props.tailFixed === true}
                disabled={!set.enabled}
                onClick={() => change({ tailFixed: subject.props.tailFixed === true ? null : true })}
              >
                {TAIL_PIN_ICON}
              </StandBarButton>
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
          case "join":
            return (
              <span key={field} className={styles.field}>
                <StandBarButton
                  aria-label={t("Open")}
                  title={t("Open")}
                  aria-pressed={str("join") !== "closed"}
                  disabled={!set.enabled}
                  onClick={() => change({ join: null, fill: null })}
                >
                  {t("Open")}
                </StandBarButton>
                <StandBarButton
                  aria-label={t("Closed")}
                  title={t("Closed")}
                  aria-pressed={str("join") === "closed"}
                  disabled={!set.enabled}
                  onClick={() => change({ join: "closed", endHead: null })}
                >
                  {t("Closed")}
                </StandBarButton>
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

const choiceLook = <V extends string>(
  t: (key: MessageKey) => string,
  look: Readonly<Record<V, { label: MessageKey; icon: ReactNode }>>,
): Record<V, StandBarChoiceLook> =>
  Object.fromEntries(
    Object.entries<{ label: MessageKey; icon: ReactNode }>(look).map(([v, l]) => [v, { ...l, label: t(l.label) }]),
  ) as Record<V, StandBarChoiceLook>

type TextBoxForm = (typeof TEXT_BOX_FORMS)[number]

// 選んだ物 subject に、入力Form field を出すか: 起点の隅（並べるのは模様だけ）は、その模様に効くときだけ（知らない模様には出さない）
const fieldShown = (catalog: CoreCatalog, subject: StyleSubject, field: StyleField): boolean => {
  if (field === "fill" && subject.item === CURVE.id) return subject.props.join === "closed"
  if (field === "arrow" && subject.item === CURVE.id) return subject.props.join !== "closed"
  if (field !== "corner") return true
  const pattern = subject.props.pattern
  const data = patternDataOf(catalog, typeof pattern === "string" ? pattern : undefined)
  return data !== undefined && patternFieldApplies(data, field)
}

// 起点の隅の名前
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
  const started = useRef(false) // この入力で、もう 1 回変えたか
  const apply = (n: number) => {
    if (n === value) return
    onCommit(n, started.current)
    started.current = true
  }
  return (
    <label className={styles.numberField} title={label}>
      {WIDTH_ICON}
      <NumberInput
        label={label}
        min={zero ? 0 : undefined}
        max={MAX_STROKE_WIDTH}
        step={1}
        value={value}
        disabled={disabled}
        enterLeaves
        accepts={n => (zero ? n >= 0 : n > 0) && n <= MAX_STROKE_WIDTH}
        onTyped={apply} // 入力の途中でも、数として読めれば見た目に反映する
        onLeave={n => {
          started.current = false
          if (n !== NOT_A_NUMBER) apply(n)
        }}
      />
    </label>
  )
}
