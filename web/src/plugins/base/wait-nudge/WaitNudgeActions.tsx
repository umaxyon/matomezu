// 待ち催促の郵便の、郵便箱の画面の選んだ郵便の下の行（スロット mail-actions）: AI待機対象ごとに、題と開く口を並べる。ボタンは置かない（開く口だけ）。
// 答えを待つ郵便は［郵便を開く］（郵便箱で選ぶ）、郵便が消えても答えを待つ物は［開く］（バインダを開く）、自動判定の断りは［開く］（断りのダイアログを開く）、
// ツールの使用の許可は AI の画面で答え、配布された設定の案内があればそのブックを開ける。答えた AI待機対象（今は待っていない物）と、AI待機対象に全部答えた郵便（answeredAt。断りを数えないので、残っている断りは除く）は、口の代わりに「答えた」を出す

import { backyardBookOf } from "../../../core/entries"
import { enumValuesOf } from "../../../core/enum"
import { readerOf, sourceOf } from "../../../core/record-source"
import { useMessages, useT } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useMailboxScreen, useShowBookInWindow } from "../mail/hooks"
import { shownOf } from "../mail/shown"
import type { MailActionsProps } from "../mail/slots"
import { mailboxOf } from "../mail/subject"
import { TOOL_DENIED_DIALOG } from "../participant/dialogs"
import { useParticipants } from "../participant/hooks"
import { aiProgramOf } from "../participant/program"
import { type UserWait, userWaitReadsOf, userWaitsIn } from "../stall/stall"
import { OneLineText } from "../text/OneLineText"
import { useOpenDialogInRecentStage } from "../utils/open-dialog-in-recent-stage"
import { waitNudgeMailOf } from "./mail"
import styles from "./WaitNudge.module.css"

export function WaitNudgeActions({ mail }: MailActionsProps) {
  const p = waitNudgeMailOf(mail.props)
  if (!p) return null
  return (
    <ul className={styles.list}>
      {p.waits.map(w => (
        <WaitRow key={w.key} wait={w} workroom={p.workroom} settled={p.answeredAt !== undefined} />
      ))}
    </ul>
  )
}

// AI待機対象 1 つの行。settled なら、郵便は回答済み（自動判定の断りは、それに依らず残っているかで決める）
function WaitRow({ wait, workroom, settled }: { wait: UserWait; workroom: string; settled: boolean }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const tr = useT()
  const participant = useParticipants().find(p => p.state === "joined" && p.workroom === workroom)
  const yard = [...catalog.backyards.values()].find(
    b =>
      b.permissionGuide &&
      participant &&
      aiProgramOf(participant.ai) === aiProgramOf(b.permissionGuide.ai) &&
      participant.aiUi === b.permissionGuide.aiUi,
  )
  const guide = yard?.permissionGuide
  const book = useMatomezuState(s =>
    yard?.requiresValue && guide && enumValuesOf(catalog, yard.requiresValue).some(v => v.id === guide.value)
      ? backyardBookOf(s, yard.id, { subject: yard.requiresValue, id: guide.value })
      : undefined,
  )
  const mailbox = useMailboxScreen()
  const showBook = useShowBookInWindow()
  const openDialog = useOpenDialogInRecentStage()
  // 今も待っているか（鍵が今の AI待機対象にあるか。許可は画面が鍵で見分けられないので、郵便が回答済みになるまで待っているとする）
  const waiting = useMatomezuState(s => {
    if (wait.kind === "tool-denied") return s.toolDenials.some(d => d.id === wait.denial)
    if (settled) return false
    if (wait.kind === "permission") return true
    const read = readerOf(catalog, sourceOf(s.records), userWaitReadsOf(catalog))
    const facts = { askingPermission: false }
    return userWaitsIn(catalog, read, workroom, facts).some(w => w.key === wait.key)
  })
  const title = useMatomezuState(s => {
    if (wait.kind === "mail") {
      const m = mailboxOf(s.records).find(x => x.id === wait.mail)
      return (m && shownOf(catalog, m, t)?.title) ?? t("Mail")
    }
    if (wait.kind === "binder") {
      const folder = s.folders[wait.binder]
      return folder?.folderRole === "binder" ? folder.title : t("Question without mail")
    }
    if (wait.kind === "message") {
      if (wait.senderRoom) return t("Message from {room} waiting for approval", { room: wait.senderRoom })
      // 郵便にホスト名は残らない。承認待ちの一覧から消えたら、送り手を省く。
      const host = s.pendingMessages.find(m => m.id === wait.message)?.senderHostName
      if (!host) return t("Message waiting for approval")
      return t("Message from {room} waiting for approval", { room: t("The user on host {host}", { host }) })
    }
    if (wait.kind === "tool-denied") return t("Stopped: auto mode refused a tool")
    return t("Permission to use a tool")
  })
  const open = () => {
    if (wait.kind === "mail") mailbox.show(wait.mail)
    else if (wait.kind === "binder") showBook(wait.book, wait.binder)
    else if (wait.kind === "tool-denied") openDialog(TOOL_DENIED_DIALOG.id, { denial: wait.denial })
  }
  return (
    <li className={styles.wait}>
      <span className={styles.text}>
        <OneLineText className={styles.title} text={title} />
        {wait.kind === "permission" && waiting && (
          <span className={styles.note}>{t("Answer it on the screen of the AI program")}</span>
        )}
      </span>
      {!waiting ? (
        <span className={styles.answered}>{t("Answered")}</span>
      ) : wait.kind === "permission" ? (
        guide && book ? (
          <ActionButton onClick={() => showBook(book)}>{tr(guide.label)}</ActionButton>
        ) : null
      ) : (
        <ActionButton onClick={open}>{t(wait.kind === "mail" ? "Open the mail" : "Open")}</ActionButton>
      )}
    </li>
  )
}
