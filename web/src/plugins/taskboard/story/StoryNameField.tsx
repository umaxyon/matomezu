// ストーリー名（ストーリーの地図の右の枠）: ふだんは名前をそのままの文字で見せるラベルと鉛筆のボタンで、鉛筆を押すと入力Form になる。
// 未登録のストーリーカードの名前は、初めから入力Form で、名前を選んでおく。Enter か入力Form を離れると、使う側が片付け（onBlur）、ラベルに戻る。
// Esc は本文と同じく何もしない。直せないときは鉛筆を出さない
import { useRef, useState } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { controlClass, EmojiText, Field, IconButton, TextField } from "../../base/ui"
import { PencilIcon } from "../icons"
import { kit } from "../kit"
import { useNameKeys } from "../useNameKeys"
import styles from "./StoryMap.module.css"
import { STORY_NAME_MAX } from "./story"

export function StoryNameField({
  value,
  canEdit,
  fresh,
  onFocus,
  onBlur,
  onChange,
}: {
  value: string
  canEdit: boolean
  fresh: boolean // 未登録のストーリーカードの名前: 初めから入力Form で、名前を選んでおく
  onFocus: () => void
  onBlur: () => void
  onChange: (name: string) => void
}) {
  const t = useMessages(kit)
  const [writing, setWriting] = useState(fresh && canEdit)
  const selectFirst = useRef(fresh)
  const { onKeyDown } = useNameKeys("keep")
  const pencil =
    canEdit && !writing ? (
      <IconButton small label={t("Edit the name")} onClick={() => setWriting(true)}>
        <PencilIcon />
      </IconButton>
    ) : null
  return (
    <Field label={t("Story name")} aside={pencil}>
      {id =>
        writing ? (
          <TextField
            id={id}
            className={controlClass}
            autoFocus
            maxLength={STORY_NAME_MAX}
            value={value}
            onFocus={e => {
              if (selectFirst.current) e.currentTarget.select()
              selectFirst.current = false
              onFocus()
            }}
            onBlur={() => {
              onBlur()
              setWriting(false)
            }}
            onKeyDown={onKeyDown}
            onChange={e => onChange(e.target.value)}
          />
        ) : (
          <div id={id} className={styles.sideNameView}>
            <EmojiText text={value} />
          </div>
        )
      }
    </Field>
  )
}
