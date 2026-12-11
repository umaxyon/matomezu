// ストーリーのプロンプトを書くダイアログ（ストーリーの地図の右の枠の、本文の見出しの右のボタンで開く）。
// 題にストーリーの番号と名前、その下にプロンプトの働きの一言、プロンプトの入力Form。保存は利用者だけのアクション 1 回で、常駐の答えを待ってから閉じる（断られたらダイアログの中に出す）。
// 入力Form の値は書きかけ置き場にも預ける（読み直したあと、同じストーリーのダイアログを開くと戻る）。
// ストーリーが無いか、書けなければ（ビジターの窓など。認可ステップに聞く）、すぐ閉じる
import { useEffect, useId, useState } from "react"
import { NO_RECORD } from "../../../plugin-api"
import {
  type DialogProps,
  PROBE_ARG,
  useActions,
  useAllowedOn,
  useCoreCatalog,
  useMessages,
  useRecord,
  useUnfinishedText,
} from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import { ActionButton, controlClass, Dialog, Form, Problem, TextArea } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { STORY_PROMPT } from "./actions"
import styles from "./StoryMap.module.css"
import { STORY, type Story, storyLabel } from "./story"

export function StoryPromptDialog({ args, onClose }: DialogProps<{ story: string }>) {
  const story = useRecord(STORY.id, args.story)
  const allowed = useAllowedOn(STORY_PROMPT.id, { prompt: PROBE_ARG }, { record: args.story }).ok
  const gone = story === NO_RECORD || !allowed
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  return story === NO_RECORD || !allowed ? null : <PromptForm story={story} onClose={onClose} />
}

function PromptForm({ story, onClose }: { story: Story; onClose: () => void }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const actions = useActions()
  const form = useId()
  const project = useRecord(PROJECT.id, story.project)
  const [prompt, setPrompt, settle] = useUnfinishedText(
    kit,
    { on: { record: { kind: STORY.id, id: story.id } }, form: "prompt" },
    story.prompt,
  )
  const [refused, setRefused] = useState<string | null>(null)
  const label = storyLabel(project === NO_RECORD ? "" : project.storyPrefix, story.number)

  const save = async () => {
    const done = await actions.performConfirmed(STORY_PROMPT.id, { prompt }, { record: story.id })
    if (!done.ok) {
      setRefused(t(refusalMessage(catalog, done, kit.message("Changed elsewhere: open the prompt again"))))
      return
    }
    settle()
    onClose()
  }

  return (
    <Dialog
      title={`${t("Story prompt")} — ${label} ${story.name}`}
      width={520}
      height={360}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary>
            {t("Save")}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready onSubmit={() => void save()}>
        <p className={styles.promptLead}>{t("What the story prompt does")}</p>
        <TextArea
          aria-label={t("Story prompt")}
          className={`${controlClass} ${styles.promptText}`}
          autoFocus
          value={prompt}
          onChange={e => setPrompt(e.target.value)}
        />
        {refused && <Problem>{refused}</Problem>}
      </Form>
    </Dialog>
  )
}
