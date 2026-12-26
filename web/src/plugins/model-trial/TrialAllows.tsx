// 試験の許し: 試験会場の、ペアリングしたホストの並び（許す・許すのをやめる）と、許す前の確かめのダイアログ。
// 許すときは、プラグインメッセージの許可もまだなら、同じ 1 回の確かめで一緒に入れる
import { useState } from "react"
import { type BulkStep, NO_ON, NO_RECORD } from "../../plugin-api"
import { type DialogProps, useActions, useAllowedOn, useMessages, useRecord, useRecords } from "../../plugin-api/ui"
import { ActionButton, Dialog, EmojiText, Problem, usePairedHosts } from "../base/ui"
import { kit } from "./kit"
import { ALLOW, PAIRED_HOST } from "./request"
import { ALLOW_SET } from "./request-actions"
import styles from "./TrialVenue.module.css"
import { TRIAL_ALLOW_DIALOG, TRIAL_VENUE_DIALOG, type TrialAllowArgs } from "./venue-dialog"

export function TrialAllows() {
  const t = useMessages(kit)
  const aliases = usePairedHosts()
  const hosts = useRecords(PAIRED_HOST, { where: [] })
  const allows = useRecords(ALLOW.id, { where: [] })
  if (hosts.length === 0) return null
  return (
    <>
      <p className={styles.heading}>
        <b>{t("Trials from paired hosts")}</b>
        <span>{t("Let the user of a paired host start trials of the AIs here")}</span>
      </p>
      <ul className={styles.allows}>
        {hosts.map(h => {
          const allowed = allows.some(a => a.id === h.id)
          return (
            <li key={h.id}>
              <EmojiText text={aliases.find(a => a.hostId === h.hostId)?.alias ?? h.name} />
              <span>{t(allowed ? "Trials allowed" : "Trials not allowed")}</span>
              {allowed ? <StopAllowing pairedHost={h.id} /> : <StartAllowing pairedHost={h.id} />}
            </li>
          )
        })}
      </ul>
    </>
  )
}

function StopAllowing({ pairedHost }: { pairedHost: string }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const args = { pairedHost, allowed: false }
  const can = useAllowedOn(ALLOW_SET.id, args, { record: pairedHost }).ok
  return (
    <ActionButton disabled={!can} onClick={() => perform(ALLOW_SET.id, args, { record: pairedHost })}>
      {t("Stop allowing")}
    </ActionButton>
  )
}

function StartAllowing({ pairedHost }: { pairedHost: string }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const can = useAllowedOn(ALLOW_SET.id, { pairedHost, allowed: true }).ok
  return (
    <ActionButton disabled={!can} onClick={() => openDialog(TRIAL_ALLOW_DIALOG.id, { pairedHost })}>
      {t("Allow…")}
    </ActionButton>
  )
}

export function TrialAllowDialog({ args: { pairedHost } }: DialogProps<TrialAllowArgs>) {
  const t = useMessages(kit)
  const { runBulk, openDialog } = useActions()
  // 閉じたら、開いた元の試験会場へ戻る
  const back = () => openDialog(TRIAL_VENUE_DIALOG.id)
  const aliases = usePairedHosts()
  const host = useRecord(PAIRED_HOST, pairedHost)
  const [failed, setFailed] = useState(false)
  if (host === NO_RECORD) return null
  const accepted = host.receiverPayloads === "accepted"
  const allow = () => {
    const steps: BulkStep[] = [
      ...(accepted
        ? []
        : [
            {
              action: "@matomezu/network:paired-host-receiver-payloads-set",
              args: { receiverPayloads: "accepted" },
              on: { record: pairedHost },
              fill: [],
            } satisfies BulkStep,
          ]),
      { action: ALLOW_SET.id, args: { pairedHost, allowed: true }, on: NO_ON, fill: [] },
    ]
    if (runBulk(steps).ok) back()
    else setFailed(true)
  }
  const alias = aliases.find(a => a.hostId === host.hostId)?.alias ?? host.name
  return (
    <Dialog title={t("Let {host} start trials?", { host: alias })} width={480} onClose={back}>
      <b>{t("Trials allowed from a host")}</b>
      <ul className={styles.allowText}>
        <li>{t("When the user there gives the OK, the trial of an AI here starts")}</li>
        <li>{t("This screen acts in your place")}</li>
        <li>{t("It uses the usage limit of the AI, and clears its conversation at the end")}</li>
        <li>{t("The text of the trial reaches the AI without your approval of each message")}</li>
        <li>{t("The workflow text of that host becomes instructions to the AI during the trial")}</li>
      </ul>
      {!accepted && (
        <>
          <b>{t("Plugin messages of that host")}</b>
          <ul className={styles.allowText}>
            <li>{t("They are allowed together. This applies to everything its plugins send, not only trials")}</li>
          </ul>
        </>
      )}
      {failed && <Problem>{t("It could not be allowed. Try again in a moment.")}</Problem>}
      <div className={styles.buttons}>
        <ActionButton onClick={back}>{t("Cancel")}</ActionButton>
        <ActionButton primary onClick={allow}>
          {t("Allow")}
        </ActionButton>
      </div>
    </Dialog>
  )
}
