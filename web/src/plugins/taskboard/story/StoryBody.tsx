// ストーリーの本文（ストーリーの地図の右の枠）: ふだんは Markdown として描いたラベルと鉛筆のボタンで、鉛筆を押すと原文の入力Form になる。
// 入力Form を離れると、使う側が片付け（onBlur）、ラベルに戻る。直せないときは鉛筆を出さない
import { useState } from "react"
import { useMessages, useUserSetting } from "../../../plugin-api/ui"
import {
  controlClass,
  Field,
  IconButton,
  MarkdownDocumentView,
  markdownDocumentOnSkin,
  TextArea,
  useMarkdownDocument,
} from "../../base/ui"
import { PencilIcon } from "../icons"
import { kit } from "../kit"
import styles from "./StoryMap.module.css"

export function StoryBody({
  of,
  value,
  canEdit,
  onFocus,
  onBlur,
  onChange,
}: {
  of: string // 読んだ物を預ける先の名前（ストーリーの id など）
  value: string
  canEdit: boolean
  onFocus: () => void
  onBlur: () => void
  onChange: (body: string) => void
}) {
  const t = useMessages(kit)
  const [writing, setWriting] = useState(false)
  const document = useMarkdownDocument(value, of)
  const softBreak = useUserSetting("@matomezu/base:soft-break") === "space" ? "space" : "line-break"
  const pencil =
    canEdit && !writing ? (
      <IconButton small label={t("Edit the body")} onClick={() => setWriting(true)}>
        <PencilIcon />
      </IconButton>
    ) : null
  return (
    <Field label={t("Story body")} aside={pencil}>
      {id =>
        writing ? (
          <TextArea
            id={id}
            className={`${controlClass} ${styles.sideBody}`}
            autoFocus
            value={value}
            onFocus={onFocus}
            onBlur={() => {
              onBlur()
              setWriting(false)
            }}
            onChange={e => onChange(e.target.value)}
          />
        ) : (
          <div id={id} className={styles.sideBodyView} style={markdownDocumentOnSkin()}>
            {value ? (
              <MarkdownDocumentView document={document} softBreak={softBreak} />
            ) : (
              <p className={styles.sideBodyEmpty}>{t("No body")}</p>
            )}
          </div>
        )
      }
    </Field>
  )
}
