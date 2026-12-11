// 閉じたプロジェクトの一覧のダイアログ: 行ごとに名前・チケットの数・［削除］。［削除］は確かめてから、利用者だけのアクション project-remove を 1 回行い、
// 常駐の答えを待つ（常駐は、行う前にデータ全体のバックアップを取る。取れなければ断るので、ダイアログの中に出す）
import { useState } from "react"
import { useActions, useCoreCatalog, useMessages, useRecords } from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import { ActionButton, Confirm, Dialog, OneLineText, Problem } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT, PROJECT_REMOVE, type Project } from "../project"
import { TICKET } from "../ticket"
import styles from "./ClosedProjects.module.css"

// 常駐がバックアップを取れずに断った理由
const BACKUP_FAILED = "backup-failed"

export function ClosedProjectsDialog({ onClose }: { onClose: () => void }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const actions = useActions()
  const closed = useRecords(PROJECT.id, { where: [{ key: "closed", eq: 1 }] })
  const [asking, setAsking] = useState<Project | null>(null)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)

  const remove = async (project: Project) => {
    setAsking(null)
    setBusy(true)
    setRefused(null)
    const done = await actions.performConfirmed(PROJECT_REMOVE.id, {}, { record: project.id })
    setBusy(false)
    if (done.ok) return
    setRefused(
      done.reason === BACKUP_FAILED
        ? t("Could not back up the data, so the project is not deleted")
        : t(refusalMessage(catalog, done, kit.message("Could not delete the project"))),
    )
  }

  return (
    <Dialog
      title={t("Closed projects")}
      width={520}
      height={400}
      onClose={onClose}
      actions={<ActionButton onClick={onClose}>{t("Close")}</ActionButton>}
    >
      {closed.length === 0 ? (
        <p className={styles.none}>{t("No project is closed")}</p>
      ) : (
        <ul className={styles.rows}>
          {closed.map(p => (
            <ClosedRow key={p.id} project={p} disabled={busy} onDelete={() => setAsking(p)} />
          ))}
        </ul>
      )}
      {refused && <Problem>{refused}</Problem>}
      {asking && (
        <Confirm
          message={t("Delete the project {name}?", { name: asking.name })}
          detail={[
            t("Its tickets, stories and ticket histories are deleted too"),
            t("The whole data is backed up before the deletion"),
          ]}
          ok={t("Delete the project")}
          cancel={t("Do not delete")}
          width={440}
          onOk={() => void remove(asking)}
          onCancel={() => setAsking(null)}
        />
      )}
    </Dialog>
  )
}

// 閉じたプロジェクト 1 つの行: 名前・チケットの数・［削除］
function ClosedRow({ project, disabled, onDelete }: { project: Project; disabled: boolean; onDelete: () => void }) {
  const t = useMessages(kit)
  const tickets = useRecords(TICKET.id, { where: [{ key: "project", eq: project.id }] })
  return (
    <li className={styles.row}>
      <OneLineText className={styles.name} text={project.name} />
      <span className={styles.count}>{t("{count} tickets", { count: `${tickets.length}` })}</span>
      <ActionButton danger disabled={disabled} onClick={onDelete}>
        {t("Delete")}
      </ActionButton>
    </li>
  )
}
