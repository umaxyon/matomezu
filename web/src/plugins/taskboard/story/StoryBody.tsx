// ストーリーの本文（ストーリーの地図の右の枠）: 下に線を引いた小見出しの下に、ふだんは Markdown として見出しを小さく抑えて描いたラベルと鉛筆のボタンで、鉛筆を押すと原文の入力Form になる。
// 入力Form を離れると、使う側が片付け（onBlur）、ラベルに戻る。直せないときは鉛筆を出さない。
// 見出しの右に、プロンプトのボタン（StoryPromptButton。登録したストーリーで、使う側が prompt に渡したときだけ）を置く
import { type ReactNode, type Ref, useState } from "react"
import { PROBE_ARG, useActions, useAllowedOn, useMessages } from "../../../plugin-api/ui"
import { CompactMarkdown, controlClass, HelpButton, IconButton, TextArea } from "../../base/ui"
import { PencilIcon } from "../icons"
import { kit } from "../kit"
import { SectionHead } from "../SectionHead"
import { STORY_PROMPT } from "./actions"
import { STORY_PROMPT_DIALOG } from "./dialog"
import styles from "./StoryMap.module.css"
import type { Story } from "./story"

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
  prompt?: ReactNode // 見出しの右に置くプロンプトのボタン（登録したストーリーだけ）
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
            {prompt}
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

// ストーリー story のプロンプトのボタン（書いてあれば印を付ける。押すとプロンプトのダイアログを開く）と、その働きを出す「？」。プロンプトを書けなければ出さない
export function StoryPromptButton({
  story,
  buttonRef,
}: {
  story: Story
  buttonRef: Ref<HTMLButtonElement> | undefined // 使い方のツアーのランドマーク
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const allowed = useAllowedOn(STORY_PROMPT.id, { prompt: PROBE_ARG }, { record: story.id }).ok
  if (!allowed) return null
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={styles.promptButton}
        aria-label={t("Write the story prompt")}
        onClick={() => actions.openDialog(STORY_PROMPT_DIALOG.id, { story: story.id })}
      >
        <PencilIcon />
        {t("Prompt")}
        {story.prompt.trim() !== "" ? <span className={styles.promptMark} title={t("The story has a prompt")} /> : null}
      </button>
      <HelpButton text={t("What the story prompt does")} label={t("Story prompt")} />
    </>
  )
}
