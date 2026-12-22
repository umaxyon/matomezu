// 郵便を開いた時点では何も保存しない。共通の設定には取り込み先の選択が要らない。
import { useState } from "react"
import { NO_RECORD } from "../../plugin-api"
import { useActions, useMessages, useRecord, useRecords } from "../../plugin-api/ui"
import { ActionButton, addresseeOf, type MailActionsProps, useAddressees } from "../base/ui"
import { kit } from "./kit"
import { FAILURE } from "./mail"
import { TRANSFER_DIALOG } from "./screen"
import { COMMON, PROJECT } from "./settings"
import { ATTACHMENT } from "./transfer"

export function WorkflowMailActions(props: MailActionsProps) {
  return <ChooseProject key={props.mail.id} {...props} />
}
function ChooseProject({ mail }: MailActionsProps) {
  const t = useMessages(kit)
  const actions = useActions()
  const peers = useAddressees()
  const attachment = useRecord(ATTACHMENT.id, mail.id)
  const projects = useRecords(PROJECT, { where: [] })
  const [target, setTarget] = useState("")
  if (!mail.fromHost || attachment === NO_RECORD) return null
  const sender = addresseeOf(peers, mail.fromHost)
  const common = attachment.file.scope === "common"
  const project = common ? COMMON : target
  return (
    <>
      {!common && (
        <select aria-label={t("Destination")} value={target} onChange={e => setTarget(e.target.value)}>
          <option value="">{t("Destination")}</option>
          {projects
            .filter(p => !p.closed)
            .map(p => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      )}
      <ActionButton
        primary
        disabled={!common && !projects.some(p => p.id === target && !p.closed)}
        onClick={() =>
          actions.openDialog(TRANSFER_DIALOG.id, { mode: "import", project, mail: mail.id, sender: sender.label })
        }
      >
        {t("Compare")}
      </ActionButton>
    </>
  )
}

export function FailureActions({ mail }: MailActionsProps) {
  const t = useMessages(kit)
  const peers = useAddressees()
  const p = FAILURE.props.parse(mail.props)
  return (
    <span>
      {t("Recipients")} · <bdi>{addresseeOf(peers, p.hostId).label}</bdi>
    </span>
  )
}
