// チケットスクリーンの帯の削除のボタンと、その確かめ: 完了のレーンにあるチケットでだけ出す（ticket-remove が完了でない物を断るのと合わせる）。
// ビジターの窓では出さず、ロック中は薄くして押せない。確かめは、リリースノートの行が記入済みのときだけ「リリースノートの行も消す」のチェックボックスを置き（既定は外す＝行を残す）、
// 常駐の答えを待って（performConfirmed）、消せたらこのスクリーンを閉じ、断られたら理由を知らせる
import { useState } from "react"
import { NO_RECORD } from "../../../plugin-api"
import { useActions, useAllowedOn, useCoreCatalog, useMessages, useScreens } from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import { Confirm, IconButton, Notice, TrashIcon, useScreenSplit } from "../../base/ui"
import { kit } from "../kit"
import { inDoneLane, type Project } from "../project"
import type { Ticket } from "../ticket"
import { TICKET_REMOVE } from "../ticket/actions"
import styles from "./TicketScreen.module.css"

export function TicketRemoveButton({
  ticket,
  project,
  label,
}: {
  ticket: Ticket
  project: Project | typeof NO_RECORD
  label: string // チケットの番号と名前（確かめの文に出す）
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const actions = useActions()
  const { close } = useScreens()
  const split = useScreenSplit()
  const [asking, setAsking] = useState(false)
  const [lineToo, setLineToo] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const written = ticket.releaseNote?.state === "written"
  const args = written ? { releaseNoteLine: "keep" as const } : {}
  const allowed = useAllowedOn(TICKET_REMOVE.id, args, { record: ticket.id })
  if (project === NO_RECORD || !inDoneLane(project, ticket.lane)) return null
  if (!allowed.ok && allowed.hidden) return null

  const remove = async () => {
    setAsking(false)
    const done = await actions.performConfirmed(
      TICKET_REMOVE.id,
      written ? { releaseNoteLine: lineToo ? "remove" : "keep" } : {},
      { record: ticket.id },
    )
    if (!done.ok) {
      setRefused(t(refusalMessage(catalog, done, kit.message("Could not delete the ticket"))))
      return
    }
    if (split.inSplit) split.close()
    else close()
  }

  return (
    <>
      <IconButton
        className={styles.remove}
        label={t("Delete the ticket")}
        disabled={!allowed.ok}
        onClick={() => {
          setLineToo(false)
          setAsking(true)
        }}
      >
        <TrashIcon size={14} />
      </IconButton>
      <span className={styles.bandDivider} aria-hidden="true" />
      {asking && (
        <Confirm
          message={t("Delete the ticket {label}?", { label })}
          detail={[t("Its ticket history and worker book are deleted too, and cannot be restored")]}
          content={
            written ? (
              <label className={styles.removeLine}>
                <input type="checkbox" checked={lineToo} onChange={e => setLineToo(e.target.checked)} />
                <span className={styles.removeLineText}>
                  <span>{t("Delete its release note line too")}</span>
                  <span className={styles.removeLineHint}>{t("Unchecked, the line stays in the release notes")}</span>
                </span>
              </label>
            ) : undefined
          }
          ok={t("Delete the ticket now")}
          danger
          cancel={t("Keep the ticket")}
          width={440}
          onOk={() => void remove()}
          onCancel={() => setAsking(false)}
        />
      )}
      {refused !== null && <Notice message={refused} close={t("Close")} onClose={() => setRefused(null)} />}
    </>
  )
}
