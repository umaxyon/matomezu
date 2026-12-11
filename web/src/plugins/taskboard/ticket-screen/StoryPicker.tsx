// チケットスクリーンのストーリーの行: 名前の右に、チケットのストーリーを選ぶ一覧（「ストーリー無し」と、プロジェクトの閉じていないストーリー。今のストーリーは閉じていても出す）。
// 直せないときは押せない。選ぶとチケットを直すアクションで、ストーリー無しは none を送る
import { useMessages } from "../../../plugin-api/ui"
import { kit } from "../kit"
import type { Project } from "../project"
import type { Story } from "../story"
import { storyChoiceLabel, storyOf } from "../story/shown"
import type { Ticket } from "../ticket"
import { STORY_UNSET_ARG } from "../ticket/actions"
import styles from "./TicketScreen.module.css"

export function StoryPicker({
  ticket,
  project,
  stories,
  canEdit,
  onChange,
}: {
  ticket: Ticket
  project: Project
  stories: readonly Story[] // プロジェクトのストーリー（番号の順）
  canEdit: boolean
  onChange: (story: string) => void
}) {
  const t = useMessages(kit)
  const current = storyOf(ticket, stories)
  const choices = stories.filter(s => !s.closed || s.id === current?.id)
  return (
    <div className={styles.assignees}>
      <span className={styles.factName}>{t("story")}</span>
      <select
        className={styles.storySelect}
        aria-label={t("story")}
        disabled={!canEdit}
        value={current?.id ?? STORY_UNSET_ARG}
        onChange={e => onChange(e.target.value)}
      >
        <option value={STORY_UNSET_ARG}>{t("No story")}</option>
        {choices.map(s => (
          <option key={s.id} value={s.id}>
            {storyChoiceLabel(project.storyPrefix, s)}
          </option>
        ))}
      </select>
    </div>
  )
}
