// 紙・向き・可変ページかの入力Form（ページを作るダイアログ usePaperControls と、設定のダイアログのページのタブ PagePaperFields）。選べる紙と向きはページのタイプの規定で決まり（1 つしか無ければ選べない）、
// バインダに入るタイプ（スライド）は、そろえる相手のいる所（ページの設定と、今あるバインダに足すページ）では紙と向きを出さない（バインダの設定でまとめて変える）。
// 可変ページかは、タイプが増やす向きの決め方を持つときだけ出す（利用者が向きを選ぶタイプなら、可変ページにすると増やす向きも選べる）。ページの設定では、変えたらすぐ、変えた項目だけをアクション page-update に渡す
import { type ReactNode, useState } from "react"
import { pageType } from "../../../core/core-catalog"
import type { GrowChoice, Orientation } from "../../../core/def/paper"
import type { BookMeta, Page } from "../../../core/schema/book"
import { NO_BOOK } from "../../../store/commands/def"
import { useMessages } from "../../../ui/i18n"
import { NO_REFUSAL } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { useBook, usePerform, useTryPerform } from "../../../ui/view-hooks"
import { Choices, ChoiceText, controlClass, Field, Line, Note, rowClass, Switch } from "../dialog-host/FormParts"
import { useRefusalText, useToastRefused } from "../dialog-host/refusal-hooks"
import { kit } from "../kit"
import { canGrow, growChoices } from "../place/grow"
import { useRefusedLabel } from "../settings/ChoiceSetting"
import { PaperFields } from "./PaperFields"
import { PAGE_UPDATE } from "./page-update"
import {
  defaultPaper,
  type PaperOptions,
  type PaperPlace,
  paperChoices,
  paperChoicesFor,
  typePaperChoices,
} from "./pages"
import { NO_LINEUP } from "./useNewPage"

// 増やす向きの名前
const GROW_TITLES = {
  "right-down": "Right and down",
  right: "Right only",
  down: "Down only",
  all: "All ways",
} as const satisfies Record<GrowChoice, string>

// 選んでいる紙・向き・可変ページか（ページの grows の値。可変ページでなければ undefined）
export interface PaperValue {
  paper: string
  orientation: Orientation
  grows: Page["grows"]
}

// 紙の入力Form で変えた項目（変えていない項目は持たない。ページを作るなら全部）
export type PaperPatch = { paper?: Page["paper"]; orientation?: Page["orientation"]; grows?: Page["grows"] | false }

// 紙の入力Form を出さないときの値（描くと何も出ない）
const NO_CONTROLS: ReactNode = null

// 選んでいる紙の入力Form（controls）と、選んだ紙（patch。ページを作るので全部）。options は選べる紙と向き
function usePaperForm(
  type: string | undefined,
  start: () => PaperValue | null,
  options: PaperOptions | null,
  shared: boolean, // 紙と向きを、そろえる相手に任せるか
) {
  const catalog = useCatalog().core
  const [value, setValue] = useState<PaperValue | null>(start)
  if (!value || !options || type === undefined) return { controls: NO_CONTROLS, patch: {} }
  const patch: PaperPatch = { paper: value.paper, orientation: value.orientation, grows: value.grows ?? false }
  const controls = (
    <PaperGrowFields
      type={type}
      value={value}
      options={options}
      shared={shared}
      growChoicesOf={growChoices(catalog, type)}
      onChange={change => setValue({ ...value, ...change })}
    />
  )
  return { controls, patch }
}

// 紙・向き・可変ページか・増やす向きの入力Form（value は選んでいる値。refused は変えたときに書けない理由。shared なら紙と向きを出さない）。
// line なら名前の列のある行に、紙と向きで 1 行、可変ページかと増やす向き（可変ページでなければ押せない）で 1 行にする（基本設定のダイアログ）
function PaperGrowFields({
  type,
  value,
  options,
  shared,
  line = false,
  growChoicesOf: choices,
  refused = () => NO_REFUSAL,
  onChange,
}: {
  type: string
  value: PaperValue
  options: PaperOptions
  shared: boolean
  line?: boolean
  growChoicesOf: readonly GrowChoice[]
  refused?: (change: Partial<PaperValue>) => string | typeof NO_REFUSAL
  onChange: (change: Partial<PaperValue>) => void
}) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const refusedLabel = useRefusedLabel()
  const chosen = value.grows === true ? undefined : value.grows // 選んでいる増やす向き
  const growing = value.grows !== undefined
  const switchWhy = refused({ grows: growing ? undefined : (choices[0] ?? true) })
  const paperFields = !shared && (
    <PaperFields
      papers={options.papers}
      orientations={options.orientations}
      paper={value.paper}
      orientation={value.orientation}
      line={line}
      refusedPaper={paper => refused({ paper })}
      refusedOrientation={orientation => refused({ orientation })}
      onPaper={paper => onChange({ paper })}
      onOrientation={orientation => onChange({ orientation })}
    />
  )
  const growSwitch = (
    <Switch
      label={t("Variable page")}
      checked={growing}
      disabled={switchWhy !== NO_REFUSAL}
      onChange={on => onChange({ grows: on ? (choices[0] ?? true) : undefined })}
    />
  )
  if (line) {
    const toward = chosen ?? choices[0]
    const growOptions = choices.map(c => {
      const why = !growing || c === chosen ? NO_REFUSAL : refused({ grows: c })
      const label = refusedLabel(t(GROW_TITLES[c]), why)
      return {
        value: c,
        label,
        icon: <ChoiceText>{t(GROW_TITLES[c])}</ChoiceText>,
        disabled: !growing || why !== NO_REFUSAL,
      }
    })
    return (
      <>
        {paperFields}
        {canGrow(catalog, type) && (
          <Line label={t("Variable page row")} help={t("Variable page help")}>
            {growSwitch}
            {toward && (
              <Choices<GrowChoice>
                label={t("Grow toward")}
                value={toward}
                options={growOptions}
                onChange={grows => onChange({ grows })}
              />
            )}
            {switchWhy !== NO_REFUSAL && <Note>{switchWhy}</Note>}
          </Line>
        )}
      </>
    )
  }
  return (
    <>
      {paperFields}
      {canGrow(catalog, type) && (
        <>
          <div className={rowClass}>
            <span>{t("Variable page")}</span>
            {growSwitch}
          </div>
          {switchWhy !== NO_REFUSAL && <Note>{switchWhy}</Note>}
        </>
      )}
      {choices.length > 0 && chosen && (
        <Field label={t("Grow toward")}>
          {id => (
            <select
              id={id}
              className={controlClass}
              value={chosen}
              onChange={e => onChange({ grows: e.target.value as GrowChoice })}
            >
              {choices.map(c => {
                const why = c === chosen ? NO_REFUSAL : refused({ grows: c })
                return (
                  <option key={c} value={c} disabled={why !== NO_REFUSAL}>
                    {refusedLabel(t(GROW_TITLES[c]), why)}
                  </option>
                )
              })}
            </select>
          )}
        </Field>
      )}
    </>
  )
}

// ページを作るダイアログの紙の入力Form: 並び lineup（ブックか、ブックの外のバインダ 1 つの並び）の所 place（紙をそろえる相手が決まる）に足す、タイプ type のページ。タイプの規定の既定から始める
export function usePaperControls(
  lineup: Pick<BookMeta, "id" | "lineup"> | typeof NO_LINEUP,
  type: string,
  place: PaperPlace = "lineup",
) {
  const catalog = useCatalog().core
  const known = lineup !== NO_LINEUP
  return usePaperForm(
    type,
    () => {
      if (!known) return null
      const from = defaultPaper(catalog, lineup, type, place)
      return { paper: from.paper, orientation: from.orientation, grows: undefined }
    },
    known ? paperChoices(catalog, lineup, type, place) : null,
    known ? pageType(catalog, type).grouping === "binder" && place !== "new-binder" : false,
  )
}

// ページの設定の紙の入力Form: 今あるページ page の紙・向き・可変ページか。変えたらすぐ page-update で書く（断られたらトーストで知らせる）。
// 書けない値は、書かずに確かめて押せなくする（形が紙に入らないなど）。そろえる相手は、ページがブックに入っていればその中から引き、入っていなければ（ブックの外のページ）タイプの規定から選ぶ
export function PagePaperFields({ page, line = false }: { page: Page; line?: boolean }) {
  const catalog = useCatalog().core
  const book = useBook() // 確定したブック
  const perform = usePerform()
  const tryPerform = useTryPerform()
  const toastRefused = useToastRefused()
  const refusalText = useRefusalText()
  const choices = growChoices(catalog, page.type)
  const first = choices[0]
  const value: PaperValue = {
    paper: page.paper,
    orientation: page.orientation,
    grows: page.grows === true && first ? first : page.grows,
  }
  const options = book !== NO_BOOK ? paperChoicesFor(catalog, book, page) : typePaperChoices(catalog, page.type)
  const argsOf = (change: Partial<PaperValue>) =>
    "grows" in change ? { ...change, grows: change.grows ?? false } : change
  return (
    <PaperGrowFields
      type={page.type}
      value={value}
      options={options}
      shared={pageType(catalog, page.type).grouping === "binder"}
      line={line}
      growChoicesOf={choices}
      refused={change => refusalText(tryPerform(PAGE_UPDATE.id, argsOf(change), { page: page.id }), "probe")}
      onChange={change => toastRefused(perform(PAGE_UPDATE.id, argsOf(change), { page: page.id }))}
    />
  )
}
