// タスクボードの題の帯の、歯車の右の［＋ チケット］: 押すと、そのプロジェクトに付ける新しく書く伝言のスタンドを、チケットを足す依頼アクションを添えて開く
// （送り先の AI がチケットを作る）。ボタンがプロジェクトそれ自身のアンカーで、付けた伝言の印もここに出る。
// 伝言を付けられないとき（ワークルームが無いなど）と、閉じたプロジェクト（チケットを足せない）には出さない
import { useCommand, useMessages } from "../../../plugin-api/ui"
import { BarButton, useAnchorRef } from "../../base/ui"
import { PlusIcon } from "../icons"
import { kit } from "../kit"
import { PROJECT, type Project } from "../project"
import { TICKET_ADD_ACTION } from "../project/note-requests"
import styles from "./AddTicketButton.module.css"

export function AddTicketButton({ project }: { project: Project }) {
  const t = useMessages(kit)
  const tell = useCommand("@matomezu/base:tell-ai")
  const anchor = useAnchorRef()
  if (project.closed || !tell.enabled) return null
  const record = { subject: PROJECT.id, id: project.id }
  return (
    <span className={styles.anchor} ref={anchor(project.id, record)}>
      <BarButton
        className={styles.add}
        aria-label={t("Add ticket by AI")}
        onClick={() =>
          tell.run({
            anchors: [project.id],
            record,
            request: { action: TICKET_ADD_ACTION, args: { project: project.id } },
            noBird: true, // 題の帯は狭く、鳥がボタンの裏に隠れる
          })
        }
      >
        <PlusIcon />
        {t("ticket")}
      </BarButton>
    </span>
  )
}
