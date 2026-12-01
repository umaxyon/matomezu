// タスクボードの題の帯に置く、ストーリーの選び: 「プロジェクト全体」と、プロジェクトのストーリー（番号の順。閉じた物には ✓）から 1 つ選ぶと、そのストーリーのチケットだけのボードになる。
// 右の鉛筆でストーリーのダイアログを開く（ストーリーを足す・直す。選んでいるストーリーがあれば、それを選んで開く）。
import { useActions, useAllowedOn, useMessages } from "../../../plugin-api/ui"
import { IconButton } from "../../base/ui"
import { PencilIcon } from "../icons"
import { kit } from "../kit"
import type { Project } from "../project"
import { STORY_ADD, STORY_UPDATE } from "./actions"
import { STORY_DIALOG } from "./dialog"
import styles from "./StoryChooser.module.css"
import { storyChoiceLabel, WHOLE_PROJECT } from "./shown"
import type { Story } from "./story"

export function StoryChooser({
  project,
  stories,
  chosen,
  onChoose,
}: {
  project: Project
  stories: readonly Story[] // プロジェクトのストーリー（番号の順）
  chosen: string // 選んでいるストーリーの id か WHOLE_PROJECT
  onChoose: (story: string) => void
}) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  // 鉛筆は、ストーリーを足せるか、選んでいるストーリーを直せるときだけ出す（閉じたプロジェクトなど）
  const canAdd = useAllowedOn(STORY_ADD.id, { project: project.id, name: "-" }).ok
  const canUpdate = useAllowedOn(STORY_UPDATE.id, {}, { record: chosen }).ok
  const value = stories.some(s => s.id === chosen) ? chosen : WHOLE_PROJECT
  return (
    <span className={styles.chooser}>
      <select
        className={styles.select}
        aria-label={t("Story to show")}
        value={value}
        onChange={e => onChoose(e.target.value)}
      >
        <option value={WHOLE_PROJECT}>{t("Whole project")}</option>
        {stories.map(s => (
          <option key={s.id} value={s.id}>
            {storyChoiceLabel(project.storyPrefix, s)}
          </option>
        ))}
      </select>
      {canAdd || canUpdate ? (
        <IconButton
          small
          label={t("Edit stories")}
          onClick={() =>
            openDialog(STORY_DIALOG.id, { project: project.id, ...(value === WHOLE_PROJECT ? {} : { story: value }) })
          }
        >
          <PencilIcon />
        </IconButton>
      ) : null}
    </span>
  )
}
