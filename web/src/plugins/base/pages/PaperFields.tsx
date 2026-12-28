// 紙のサイズと向きを選ぶ 2 つの入力Form（ページの設定・新しいページ・バインダの設定のダイアログで使う）。
// line なら名前の列のある行 1 つに、紙のセレクトFormと向きのボタンを並べる（基本設定のダイアログ）。選べる紙 papers と向き orientations の中から選ぶ。選べる物が 1 つだけか、locked なら押せない。refusedPaper・refusedOrientation が理由を返す物は、押せなくして名前に理由を添える
import type { Orientation } from "../../../core/def/paper"
import { useMessages } from "../../../ui/i18n"
import { NO_REFUSAL } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { useRefusedLabel } from "../dialog-host/ChoiceSetting"
import { Choices, ChoiceText, compactControlClass, controlClass, Field, Line } from "../dialog-host/FormParts"
import { kit } from "../kit"

// 向きの名前
const ORIENTATION_TITLES = { portrait: "Portrait", landscape: "Landscape" } as const satisfies Record<
  Orientation,
  string
>

interface Props {
  papers: readonly string[]
  orientations: readonly Orientation[]
  paper: string
  orientation: Orientation
  locked?: boolean
  line?: boolean
  refusedPaper?: (paper: string) => string | typeof NO_REFUSAL
  refusedOrientation?: (orientation: Orientation) => string | typeof NO_REFUSAL
  onPaper: (paper: string) => void
  onOrientation: (orientation: Orientation) => void
}

export function PaperFields({
  papers,
  orientations,
  paper,
  orientation,
  locked = false,
  line = false,
  refusedPaper = () => NO_REFUSAL,
  refusedOrientation = () => NO_REFUSAL,
  onPaper,
  onOrientation,
}: Props) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const refusedLabel = useRefusedLabel()
  const paperOptions = papers.map(p => {
    const def = catalog.papers.get(p)
    const why = p === paper ? NO_REFUSAL : refusedPaper(p)
    return (
      <option key={p} value={p} disabled={why !== NO_REFUSAL}>
        {refusedLabel(def ? t(def.title) : t("Unknown paper"), why)}
      </option>
    )
  })
  if (line) {
    const choices = orientations.map(o => {
      const why = o === orientation ? NO_REFUSAL : refusedOrientation(o)
      const label = refusedLabel(t(ORIENTATION_TITLES[o]), why)
      const disabled = locked || orientations.length < 2 || why !== NO_REFUSAL
      return { value: o, label, icon: <ChoiceText>{t(ORIENTATION_TITLES[o])}</ChoiceText>, disabled }
    })
    return (
      <Line label={t("Paper")}>
        <select
          aria-label={t("Paper size")}
          className={compactControlClass}
          value={paper}
          disabled={locked || papers.length < 2}
          onChange={e => onPaper(e.target.value)}
        >
          {paperOptions}
        </select>
        <Choices<Orientation> label={t("Orientation")} value={orientation} options={choices} onChange={onOrientation} />
      </Line>
    )
  }
  return (
    <>
      <Field label={t("Paper size")}>
        {id => (
          <select
            id={id}
            className={controlClass}
            value={paper}
            disabled={locked || papers.length < 2}
            onChange={e => onPaper(e.target.value)}
          >
            {paperOptions}
          </select>
        )}
      </Field>
      <Field label={t("Orientation")}>
        {id => (
          <select
            id={id}
            className={controlClass}
            value={orientation}
            disabled={locked || orientations.length < 2}
            onChange={e => onOrientation(orientations.find(o => o === e.target.value) ?? orientation)}
          >
            {orientations.map(o => {
              const why = o === orientation ? NO_REFUSAL : refusedOrientation(o)
              return (
                <option key={o} value={o} disabled={why !== NO_REFUSAL}>
                  {refusedLabel(t(ORIENTATION_TITLES[o]), why)}
                </option>
              )
            })}
          </select>
        )}
      </Field>
    </>
  )
}
