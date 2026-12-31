// チケットスクリーンの左の枠の項目: 題と値の組・チケットの名前（鉛筆で直す）・段を選ぶスライダー（優先度・チケットボリューム）
import { type CSSProperties, useState } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { EmojiText, IconButton, TextField } from "../../base/ui"
import { PencilIcon } from "../icons"
import { kit } from "../kit"
import { TICKET_NAME_MAX } from "../ticket"
import { useNameKeys } from "../useNameKeys"
import styles from "./TicketScreen.module.css"

export function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <span>
      <span className={styles.factName}>{name}</span>
      {children}
    </span>
  )
}

// チケットの名前: 鉛筆で直す。Enter かフォーカスが外れたら決め、Esc でやめる。空なら元の名前に戻す。
// 決めるのは、鉛筆を押したときの名前 from から字を変えたときだけ（今の名前と比べると、書いている間にほかで変わった名前を、触っていない古い字で戻してしまう）
export function TicketNameField({
  name,
  canEdit,
  onEditing,
  onRename,
}: {
  name: string
  canEdit: boolean
  onEditing: (on: boolean) => void
  onRename: (name: string) => void
}) {
  const t = useMessages(kit)
  const [draft, setDraft] = useState<{ from: string; text: string } | null>(null)
  const { onKeyDown, endOf } = useNameKeys("revert")
  const finish = () => {
    const next = draft?.text.trim() ?? ""
    if (endOf() === "commit" && draft !== null && next !== "" && next !== draft.from) onRename(next)
    setDraft(null)
    onEditing(false)
  }
  return (
    <div className={styles.titleRow}>
      {draft === null ? (
        <>
          <h2 className={styles.name}>
            <EmojiText text={name} />
          </h2>
          {canEdit ? (
            <IconButton
              small
              label={t("Edit the name")}
              onClick={() => {
                setDraft({ from: name, text: name })
                onEditing(true)
              }}
            >
              <PencilIcon />
            </IconButton>
          ) : null}
        </>
      ) : (
        <TextField
          ref={el => el?.focus()}
          className={styles.nameInput}
          aria-label={t("Ticket name")}
          aria-invalid={draft.text.trim() === ""}
          maxLength={TICKET_NAME_MAX}
          value={draft.text}
          onChange={e => setDraft({ ...draft, text: e.target.value })}
          onKeyDown={onKeyDown}
          onBlur={finish}
        />
      )}
    </div>
  )
}

// 段を選ぶスライダー（優先度・チケットボリューム）: 段の数だけ止まる所があり、その下に点。選んでいる段の名前だけを、その点の下に出す（両端の段では幅の中へ寄せる）。つまみを動かしている間は値を持ち、離したとき（キーなら 1 段ごと）に送る
export function StepSlider<T extends string>({
  title,
  steps,
  value,
  nameOf,
  canEdit,
  onChange,
}: {
  title: string
  steps: readonly T[]
  value: T
  nameOf: (step: T) => string
  canEdit: boolean
  onChange: (step: T) => void
}) {
  const [drag, setDrag] = useState<number | null>(null)
  const index = drag ?? steps.indexOf(value)
  const shown = steps[index] ?? value
  const commit = () => {
    const next = drag === null ? undefined : steps[drag]
    setDrag(null)
    if (next !== undefined && next !== value) onChange(next)
  }
  return (
    <label className={styles.step}>
      <span className={styles.factName}>{title}</span>
      <span className={styles.slider} style={{ width: `${steps.length * 32}px` }}>
        <input
          type="range"
          min={0}
          max={steps.length - 1}
          step={1}
          value={index}
          disabled={!canEdit}
          aria-valuetext={nameOf(shown)}
          onChange={e => setDrag(Number(e.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
        <span className={styles.ticks} aria-hidden="true">
          {steps.map((step, i) => (
            <span key={step} data-on={i <= index} />
          ))}
        </span>
        <span className={styles.stepName} aria-hidden="true">
          <span
            data-edge={index === 0 ? "start" : index === steps.length - 1 ? "end" : undefined}
            style={{ "--at": index / Math.max(steps.length - 1, 1) } as CSSProperties}
          >
            {nameOf(shown)}
          </span>
        </span>
      </span>
    </label>
  )
}
