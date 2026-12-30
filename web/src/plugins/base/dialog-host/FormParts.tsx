// 入力のダイアログのコンポーネント: 名前の付いた入力Formと、決めるボタンの行・見出しの行に置くボタン、区分・横に並べる行・名前と入力の組。
// 見た目の決まり（文字・余白・区分・ボタン）は Dialog.module.css の冒頭
import { type MouseEvent, type ReactNode, type Ref, useId } from "react"
import { NO_HELP } from "../../../ui/plugin"
import { EmojiText } from "../text/EmojiText"
import { OneLineText } from "../text/OneLineText"
import { HelpButton } from "../utils/HelpButton"
import styles from "./Dialog.module.css"

export const controlClass = styles.control
export const compactControlClass = `${styles.control} ${styles.compact}` // 中身の幅だけの入力Form
export const rowClass = styles.row
export const inlineClass = styles.inline // 横に並べる行（入らなければ次の行へ）
export const pairClass = styles.pair // 名前と入力の組
export const dividerClass = styles.divider // 横に並べた物の間の縦の線
export const ruleClass = styles.rule // 行の並びを分ける横の線
export const lineTextClass = styles.lineText // 行（Line）の中の、書けない値の文字（残りの幅に伸び、収まらなければ … で切る）
export const linesClass = styles.lines // 名前の列のある行（Line）を、名前の列をそろえて並べる入れ物（間の入れ物は display: contents にする）

// 区分: 見出しと右へ伸びる線、その下に入力Form（Dialog.module.css の冒頭の決まり）。help があれば見出しの右に「？」を置く
export function Section({
  title,
  help,
  children,
}: {
  title: string
  help?: string | typeof NO_HELP
  children: ReactNode
}) {
  return (
    <fieldset className={styles.section}>
      <legend className={styles.sectionTitle}>
        {title}
        {help !== undefined && help !== NO_HELP && <HelpButton text={help} label={title} />}
      </legend>
      {children}
    </fieldset>
  )
}

// 名前の列のある行（基本設定・タイプの設定のダイアログ）: 左の決まった幅の列に名前と、help があれば「？」、右に入力（children）を横に並べる。
// fill なら、children を枠の無い入れ物に包んで行の残りの幅に伸ばす（本文の入力Form など）
export function Line({
  label,
  help,
  fill = false,
  children,
}: {
  label: string
  help?: string | typeof NO_HELP
  fill?: boolean
  children: ReactNode
}) {
  return (
    <div className={styles.line}>
      <span className={styles.lineLabel}>
        {label}
        {help !== undefined && help !== NO_HELP && <HelpButton text={help} label={label} />}
      </span>
      <div className={styles.lineBody}>{fill ? <div className={styles.fill}>{children}</div> : children}</div>
    </div>
  )
}

// 行（Line）の中の 2 つめからの入力に添える小さな名前
export function LinePart({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className={styles.linePart}>
      {label}
      {children}
    </span>
  )
}

// 決められなかった理由の 1 行（決めるボタンを押して断られたとき）
export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className={styles.problem}>
      {children}
    </p>
  )
}

// 入力Formに添える薄い 1 行（選べない選択肢の理由など）
export function Note({ children }: { children: ReactNode }) {
  return <p className={styles.note}>{children}</p>
}

// children は入力Formの id を受け取って、入力のコンポーネントを返す。aside は名前の行の右に置くコンポーネント。help があれば名前のすぐ右に「？」を置く（label は「？」の読み上げの名前）
export function Field({
  label,
  help,
  aside,
  children,
}: {
  label: string
  help?: { text: string; label: string }
  aside?: ReactNode
  children: (id: string) => ReactNode
}) {
  const id = useId()
  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        {help ? (
          <span className={styles.labelHelp}>
            <label htmlFor={id}>{label}</label>
            <HelpButton {...help} />
          </span>
        ) : (
          <label htmlFor={id}>{label}</label>
        )}
        {aside}
      </div>
      {children(id)}
    </div>
  )
}

// 選択肢のどれも選んでいないときの値（Choices の clearable と InheritChoices。選択肢の値は文字列なので、文字列でない値）
export const NO_CHOICE: unique symbol = Symbol("no choice")

// 1 つを選ぶ並び（Choices・RowChoices）の、選んでいる値と変わった知らせ。clearable なら、どれも選ばない（NO_CHOICE）を許す
type ChoiceValue<V extends string> =
  | { value: V; onChange: (value: V) => void; clearable?: false }
  | { value: V | typeof NO_CHOICE; onChange: (value: V | typeof NO_CHOICE) => void; clearable: true }

// 選択肢から 1 つを選ぶボタンの並び（名前は label。選択肢ごとに値・名前・中身のアイコン。中は見えないラジオボタン）。
// clearable なら、どれも選ばない（NO_CHOICE）を許し、選んでいる物をもう一度押すと外す。disabled の選択肢は灰色で押せない
export function Choices<V extends string>({
  label,
  value,
  options,
  onChange,
  clearable,
}: {
  label: string
  options: readonly { value: V; label: string; icon: ReactNode; disabled?: boolean }[]
} & ChoiceValue<V>) {
  const name = useId()
  return (
    <fieldset aria-label={label} className={styles.choices}>
      {options.map(o => (
        <ChoiceRow
          key={o.value}
          className={styles.choice}
          title={o.label}
          name={name}
          option={o}
          label={o.label}
          {...({ value, onChange, clearable } as ChoiceValue<V>)}
        >
          {o.icon}
        </ChoiceRow>
      ))}
    </fieldset>
  )
}

// 1 つを選ぶ並び（Choices・RowChoices）の 1 つの選択肢: 見えないラジオボタンと、その後ろの children を包む行（className・title）。
// label は、行の文字が無いときの読み上げの名前。clearable なら、選んでいる物をもう一度押すと外す
function ChoiceRow<V extends string>({
  name,
  option,
  label,
  className,
  title,
  value,
  onChange,
  clearable,
  rowRef,
  children,
}: {
  name: string
  option: { value: V; disabled?: boolean }
  rowRef?: Ref<HTMLLabelElement> | undefined
  label?: string
  className: string | undefined
  title?: string
  children: ReactNode
} & ChoiceValue<V>) {
  const change = onChange as (value: V | typeof NO_CHOICE) => void
  return (
    <label ref={rowRef} className={className} title={title}>
      <input
        type="radio"
        className={styles.radio}
        name={name}
        value={option.value}
        aria-label={label}
        disabled={option.disabled}
        checked={option.value === value}
        onChange={() => change(option.value)}
        onClick={() => {
          if (clearable && option.value === value) change(NO_CHOICE)
        }}
      />
      {children}
    </label>
  )
}

// RowChoices の選択肢: 値・名前・名前の左の絵（icon）・名前の右に置く物（aside。添え字など）。disabled は薄く押せない
export type RowChoice<V extends string> = {
  value: V
  label: string
  icon?: ReactNode
  aside?: ReactNode
  disabled?: boolean
  ref?: Ref<HTMLLabelElement> | undefined // 行に付ける ref（使い方のツアーが指す行など）
}
// RowChoices の組: 見出し（heading）と、その右に置く物（aside。印と訳など）と、組の選択肢
export type RowChoiceGroup<V extends string> = {
  heading: string
  aside?: ReactNode
  options: readonly RowChoice<V>[]
}

// 選択肢から 1 つを名前で選ぶ、縦に 1 行ずつの並び（名前は label。選択肢は options か、見出しで分けた組 groups）。
// 中は Choices と同じ見えないラジオボタン（矢印キーで組をまたいで動く）で、選んだ行は Choices の選んだ見た目。clearable は Choices と同じ
export function RowChoices<V extends string>(
  props: { label: string } & ({ options: readonly RowChoice<V>[] } | { groups: readonly RowChoiceGroup<V>[] }) &
    ChoiceValue<V>,
) {
  const name = useId()
  const rows = (options: readonly RowChoice<V>[]) =>
    options.map(o => (
      <ChoiceRow
        key={o.value}
        className={styles.rowChoice}
        name={name}
        option={o}
        rowRef={o.ref}
        {...({ value: props.value, onChange: props.onChange, clearable: props.clearable } as ChoiceValue<V>)}
      >
        {o.icon}
        <OneLineText className={styles.rowChoiceLabel} text={o.label} />
        {o.aside}
      </ChoiceRow>
    ))
  return (
    <fieldset aria-label={props.label} className={styles.rowChoices}>
      {"groups" in props
        ? props.groups.map((g, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 見出しは重なり得る（ホストの名前など）ので、並びの番号で見分ける
            <fieldset key={i} aria-label={g.heading} className={styles.rowChoices}>
              <span className={styles.rowChoiceHeading}>
                <span>
                  <EmojiText text={g.heading} />
                </span>
                {g.aside}
              </span>
              {rows(g.options)}
            </fieldset>
          ))
        : rows(props.options)}
    </fieldset>
  )
}

// 選択肢から複数を選べる、Choices と同じ見た目のボタンの並び（選んでいる物の値の並びが values。押すと入り切りする）
export function MultiChoices<V extends string>({
  label,
  values,
  options,
  onChange,
}: {
  label: string
  values: readonly V[]
  options: readonly { value: V; label: string; icon: ReactNode }[]
  onChange: (values: V[]) => void
}) {
  return (
    <fieldset aria-label={label} className={styles.choices}>
      {options.map(o => (
        <label key={o.value} className={styles.choice} title={o.label}>
          <input
            type="checkbox"
            className={styles.radio}
            value={o.value}
            aria-label={o.label}
            checked={values.includes(o.value)}
            onChange={() =>
              onChange(values.includes(o.value) ? values.filter(v => v !== o.value) : [...values, o.value])
            }
          />
          {o.icon}
        </label>
      ))}
    </fieldset>
  )
}

// 文字の選択肢の中身（Choices の icon に渡す。ボタンは文字の幅だけ広がる）
export function ChoiceText({ children }: { children: ReactNode }) {
  return <span className={styles.choiceText}>{children}</span>
}

// 継承できる設定の、選択肢から 1 つを選ぶボタンの並び（値を持たなければ、上の物の値を継ぐ設定）。左端に継承のボタン
// （文字で inherit.label、ポインタを乗せた名前は inherit.title。選ぶと値は NO_CHOICE）を置き、続けて選択肢を Choices と同じに並べる
export function InheritChoices<V extends string>({
  label,
  inherit,
  value,
  options,
  onChange,
}: {
  label: string
  inherit: { label: string; title: string }
  value: V | typeof NO_CHOICE // NO_CHOICE は継ぐ
  options: readonly { value: V; label: string; icon: ReactNode }[]
  onChange: (value: V | typeof NO_CHOICE) => void
}) {
  const all = [{ value: "" as const, label: inherit.title, icon: <ChoiceText>{inherit.label}</ChoiceText> }, ...options]
  return (
    <Choices<V | "">
      label={label}
      value={value === NO_CHOICE ? "" : value}
      options={all}
      onChange={v => onChange(v === "" ? NO_CHOICE : v)}
    />
  )
}

// 入力Formを並べた form。決めるボタンか、決めるキー（キーバインドの dialog-submit。複数行のテキストFormの中では dialog-submit-writing）で onSubmit。ready でなければ送らない。
// 1 行のテキストFormの Enter でブラウザが送る動き（暗黙の送信）は止める（Enter はキーバインドが受ける）。
// submit があれば最後の行の右に決めるボタンを置き、無ければ置かない（見出しの行に ActionButton で置くときは、id をその form に渡す）
export function Form({
  id,
  submit,
  ready,
  disabled = false,
  fill = false,
  onSubmit,
  children,
}: {
  id?: string
  submit?: string
  ready: boolean
  disabled?: boolean // 中の項目を全部押せなくする（認可ステップが止めているときなど）
  fill?: boolean // 高さを決めたダイアログの、中身の高さいっぱいに広げる
  onSubmit: () => void
  children: ReactNode
}) {
  return (
    <form
      id={id}
      className={styles.form}
      data-fill={fill}
      onKeyDown={e => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault()
      }}
      onSubmit={e => {
        e.preventDefault()
        if (ready) onSubmit()
      }}
    >
      <fieldset className={styles.fields} disabled={disabled}>
        {children}
      </fieldset>
      {submit && (
        <div className={styles.actions}>
          <button type="submit" className={styles.submit} disabled={!ready}>
            {submit}
          </button>
        </div>
      )}
    </form>
  )
}

// 決めるボタンの無い入力Formの並び（変えたらすぐ書くダイアログ。並べ方は Form と同じ）。disabled なら中の項目を全部押せなくする（先頭に置く lead は押せる。鍵など）
export function Fields({
  lead,
  disabled = false,
  children,
}: {
  lead?: ReactNode
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <div className={styles.form}>
      {lead}
      <fieldset className={styles.fields} disabled={disabled}>
        {children}
      </fieldset>
    </div>
  )
}

// 入り切りのスイッチ（名前は label）。押せない間（disabled）は、入っていても切れて見せる（親の設定が切れていて効かない項目など）。
// keepsValue なら、押せない間も今の値のまま薄く見せる（値は効いているが、切り替えたら断られる項目）
export function Switch({
  id,
  label,
  checked,
  disabled = false,
  keepsValue = false,
  onChange,
}: {
  id?: string
  label: string
  checked: boolean
  disabled?: boolean
  keepsValue?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      className={styles.switch}
      aria-label={label}
      aria-checked={checked && (keepsValue || !disabled)}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  )
}

// 見出しの行などに置くボタン。form を渡すと、その form を送るボタンになる（primary は強調する）。
// pressed を渡すと、押すたびに入り切りする印のボタン（入っている間は強調の色の縁取り）。danger は消すなど取り消せない操作のボタン（赤い文字と縁）。
// raised は、地の色の上で目立たせるボタン（浮いた面の色の地と、濃い縁）
export function ActionButton({
  form,
  primary = false,
  danger = false,
  raised = false,
  disabled = false,
  pressed,
  onClick,
  ref,
  children,
}: {
  form?: string
  ref?: Ref<HTMLButtonElement> | undefined
  primary?: boolean
  danger?: boolean
  raised?: boolean
  disabled?: boolean
  pressed?: boolean
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void
  children: ReactNode
}) {
  return (
    <button
      ref={ref}
      type={form ? "submit" : "button"}
      form={form}
      className={primary ? styles.submit : styles.plain}
      data-danger={danger || undefined}
      data-raised={raised || undefined}
      disabled={disabled}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

// セレクトFormとボタンをつなげたコンポーネント: 選んだ値でボタンの動きをする（例: [最大行 ▾](にそろえる)）。label はセレクトFormの名前。
// ボタンはいくつでもつなげられ、選ぶ物の切り替えに使うときは、押してあるか（pressed）を見せる（例: [2 ▾](半角スペース)(Tab)）
export type SelectButtonPart = {
  label: string // ボタンの名前
  pressed?: boolean // 押してあるか（切り替えに使うときだけ書く）
  onClick: () => void
}

export function SelectButton<V extends string>({
  label,
  value,
  options,
  buttons,
  onChange,
}: {
  label: string
  value: V
  options: readonly { value: V; label: string }[]
  buttons: readonly SelectButtonPart[]
  onChange: (value: V) => void
}) {
  return (
    <span className={styles.selectButton}>
      <select aria-label={label} value={value} onChange={e => onChange(e.target.value as V)}>
        {options.map(o => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {buttons.map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: ボタンは並びが変わらず、名前が同じこともある
        <button key={i} type="button" aria-pressed={b.pressed} onClick={b.onClick}>
          {b.label}
        </button>
      ))}
    </span>
  )
}

// スイッチと、入れているときだけその下に開く枠（スイッチに属する入力Form。地の色を変えた四角い枠で、サブメニューと分かるように）。
// 開け閉めは高さを滑らかに変える。onChange はスイッチを押したとき（入れるか切るかは使う側が決める）
export function SwitchPanel({
  label,
  title,
  checked,
  onChange,
  children,
}: {
  label: string
  title?: string // 枠の中の見出し（区分の見出しと同じ見た目で、線は無い）
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <div className={styles.switchPanel} data-open={checked}>
      <div className={styles.row}>
        <span>{label}</span>
        <Switch label={label} checked={checked} onChange={onChange} />
      </div>
      <div className={styles.panelSlide} inert={!checked} aria-hidden={!checked}>
        <fieldset className={styles.panel}>
          {title && <legend className={styles.panelTitle}>{title}</legend>}
          {children}
        </fieldset>
      </div>
    </div>
  )
}
