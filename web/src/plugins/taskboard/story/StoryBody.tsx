// ストーリーの本文（ストーリーの地図の右の枠）: 下に線を引いた小見出しの下に、ふだんは Markdown として見出しを小さく抑えて描いたラベルと鉛筆のボタンで、鉛筆を押すと原文の入力Form になる。
// 入力Form を離れると、使う側が片付け（onBlur）、ラベルに戻る。直せないときは鉛筆を出さない。
// 見出しの右に、プロンプトのボタン（書いてあれば印を付ける。押すとプロンプトのダイアログを開く）と、その働きを出す「？」を置く（prompt を渡したときだけ）
import { useState } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { CompactMarkdown, controlClass, HelpButton, IconButton, TextArea } from "../../base/ui"
import { PencilIcon } from "../icons"
import { kit } from "../kit"
import { SectionHead } from "../SectionHead"
import styles from "./StoryMap.module.css"

export function StoryBody({
  of,
  value,
  canEdit,
  onFocus,
  onBlur,
  onChange,
  prompt,
}: {
  of: string // 読んだ物を預ける先の名前（ストーリーの id など）
  value: string
  canEdit: boolean
  onFocus: () => void
  onBlur: () => void
  onChange: (body: string) => void
  prompt?: { written: boolean; onOpen: () => void } // 登録したストーリーで、プロンプトを書けるときだけ
}) {
  const t = useMessages(kit)
  const [writing, setWriting] = useState(false)
  const pencil =
    canEdit && !writing ? (
      <IconButton small label={t("Edit the body")} onClick={() => setWriting(true)}>
        <PencilIcon />
      </IconButton>
    ) : null
  return (
    <div className={styles.sideSection}>
      <SectionHead
        aside={
          <span className={styles.bodyAside}>
            {prompt ? (
              <>
                <button
                  type="button"
                  className={styles.promptButton}
                  aria-label={t("Write the story prompt")}
                  onClick={prompt.onOpen}
                >
                  <PencilIcon />
                  {t("Prompt")}
                  {prompt.written ? <span className={styles.promptMark} title={t("The story has a prompt")} /> : null}
                </button>
                <HelpButton text={t("What the story prompt does")} label={t("Story prompt")} />
              </>
            ) : null}
            {pencil}
          </span>
        }
      >
        {t("Story body")}
      </SectionHead>
      {writing ? (
        <TextArea
          aria-label={t("Story body")}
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
      ) : value ? (
        <CompactMarkdown className={styles.sideBodyView} text={value} of={of} onSkin />
      ) : (
        <p className={styles.sideBodyEmpty}>{t("No body")}</p>
      )}
    </div>
  )
}
