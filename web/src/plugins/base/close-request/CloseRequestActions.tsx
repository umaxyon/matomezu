// クローズリクエスト郵便の、郵便箱の画面の選んだ郵便の下の行（参加者リストの行の封筒の吹き出しにも同じ物を出す）:
// AI が添えた確かめた事・確かめていない事と、尋ねている間は OK のボタン（OK のあとが閉じるなら、作業の種類が名乗る閉じるアクションを作業のレコードに行う。
// ほかは close-request-ok。確かめは挟まない）と［直しを頼む］。OK 済みの物と終わった物は、OK・閉じた・取り下げと時刻と、取り下げた理由を出す

import { useState } from "react"
import type { ActionId, MessageKey } from "../../../core/catalog"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { useUnfinishedText } from "../../../ui/unfinished-hooks"
import { PROBE_ARG, useActions, useAllowedOn, useCoreCatalog, useSettings } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import own from "../mail/Mail.module.css"
import type { MailActionsProps } from "../mail/slots"
import { TextArea } from "../text/TextField"
import { useIsTourMail } from "../usage-tour/last-made"
import { TOUR_MAIL_CLOSE_OK_LANDMARK } from "../usage-tour/press-landmarks"
import { dateTimeText } from "../utils/shown-time"
import { useCanSend } from "../window-io/hooks"
import {
  CLOSE_REQUEST,
  CLOSE_REQUEST_OK,
  CLOSE_REQUEST_REVISE,
  type CloseRequest,
  closeRequestMailOf,
  closeWorkActionOf,
} from "."
import styles from "./CloseRequest.module.css"
import { CLOSE_REQUEST_SHOWN } from "./CloseRequestMark"

export function CloseRequestActions({ mail }: MailActionsProps) {
  const props = closeRequestMailOf(mail.props)
  const id = props?.request
  const record = useMatomezuState(s => (id === undefined ? undefined : s.records[CLOSE_REQUEST.id]?.[id]))
  const request = CLOSE_REQUEST.record.safeParse(record).data
  if (!props || !request) return null
  return (
    <>
      {props.checked || props.unchecked ? <Report checked={props.checked} unchecked={props.unchecked} /> : null}
      {request.state === "asking" ? <Asking request={request} mail={mail.id} /> : <Settled request={request} />}
    </>
  )
}

// 確かめた事・確かめていない事（空の並びは「なし」）
function Report({
  checked,
  unchecked,
}: {
  checked?: readonly string[] | undefined
  unchecked?: readonly string[] | undefined
}) {
  const t = useMessages(kit)
  const list = (title: MessageKey, lines: readonly string[] | undefined) =>
    lines === undefined ? null : (
      <>
        <b>{t(title)}</b>
        <ul>
          {lines.length > 0 ? (
            lines.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 申告の行は AI が書いた順の並びで、並べ替えない
              <li key={i}>{line}</li>
            ))
          ) : (
            <li>{t("Report none")}</li>
          )}
        </ul>
      </>
    )
  return (
    <div className={styles.report}>
      {list(kit.message("Report checked"), checked)}
      {list(kit.message("Report unchecked"), unchecked)}
    </div>
  )
}

// 終わった物と OK 済みの物の行: 札（状態と時刻）と、OK のあとの動き・取り下げた理由・頼んだ直し
function Settled({ request }: { request: CloseRequest }) {
  const { lang } = useSettings()
  const t = useMessages(kit)
  const okayed = request.state === "okayed"
  const at = okayed ? request.okayedAt : request.settledAt
  const note = okayed
    ? t(request.afterOk === "ask-again" ? "Okayed ask-again" : "Okayed ai-closes")
    : request.revise
      ? t("Asked for changes: {text}", { text: request.revise })
      : request.reason
        ? t("Could not deliver: {reason}", { reason: request.reason })
        : undefined
  return (
    <p className={`${own.meta} ${styles.state}`}>
      <span className={styles.badge}>
        {t(CLOSE_REQUEST_SHOWN[request.state].text)}
        {at ? (
          <>
            {" "}
            <time>{dateTimeText(at, lang)}</time>
          </>
        ) : null}
      </span>
      {note ? <span>{note}</span> : null}
    </p>
  )
}

// 尋ねている間: OK のボタンと［直しを頼む］（押すと、頼む文を書く入力に替わる）
function Asking({ request, mail }: { request: CloseRequest; mail: string }) {
  const catalog = useCoreCatalog()
  const [revising, setRevising] = useState(false)
  const action = closeWorkActionOf(catalog, request.work)
  if (!action) return null
  if (revising) return <Revise request={request.id} onDone={() => setRevising(false)} />
  const afterOk = request.afterOk ?? "close"
  return (
    <div className={styles.buttons}>
      {afterOk === "close" ? (
        <CloseButton action={action} record={request.work.id} mail={mail} />
      ) : (
        <OkButton request={request.id} label={afterOk === "ask-again" ? "OK ask-again" : "OK ai-closes"} />
      )}
      <ReviseButton request={request.id} onClick={() => setRevising(true)} />
    </div>
  )
}

// ［閉じて OK］: 郵便 mail が尋ねる作業のレコード record に閉じるアクション action を行う（行えないときは押せない）
function CloseButton({ action, record, mail }: { action: string; record: string; mail: string }) {
  const t = useMessages(kit)
  const actions = useActions()
  const isTourMail = useIsTourMail()
  const tourClose = useLandmarkRef<HTMLButtonElement>(TOUR_MAIL_CLOSE_OK_LANDMARK.id)
  // 作業の種類が名乗るアクションは、どれかを型で言えないので、id を言い張る
  const id = action as ActionId
  const canSend = useCanSend()
  const allowed = useAllowedOn(id, {} as never, { record }).ok && canSend
  const close = () => {
    const done = actions.performById(action, {}, { record })
    if (!done.ok) actions.showToast({ kind: "warn", message: kit.message("Could not close") })
  }
  return (
    <ActionButton ref={isTourMail(mail) ? tourClose : undefined} primary onClick={close} disabled={!allowed}>
      {t("Close OK")}
    </ActionButton>
  )
}

// OK（OK のあとが閉じる以外）: クローズリクエスト request を OK 済みにする
function OkButton({ request, label }: { request: string; label: "OK ai-closes" | "OK ask-again" }) {
  const t = useMessages(kit)
  const actions = useActions()
  const canSend = useCanSend()
  const allowed = useAllowedOn(CLOSE_REQUEST_OK.id, {}, { record: request }).ok && canSend
  const ok = () => {
    const done = actions.perform(CLOSE_REQUEST_OK.id, {}, { record: request })
    if (!done.ok) actions.showToast({ kind: "warn", message: kit.message("Could not close") })
  }
  return (
    <ActionButton primary onClick={ok} disabled={!allowed}>
      {t(label)}
    </ActionButton>
  )
}

function ReviseButton({ request, onClick }: { request: string; onClick: () => void }) {
  const t = useMessages(kit)
  const allowed = useAllowedOn(CLOSE_REQUEST_REVISE.id, { text: PROBE_ARG }, { record: request }).ok
  return (
    <ActionButton onClick={onClick} disabled={!allowed}>
      {t("Ask for changes")}
    </ActionButton>
  )
}

// 直しを頼む文の入力（書きかけ置き場に預ける）と［送る］［キャンセル］
function Revise({ request, onDone }: { request: string; onDone: () => void }) {
  const canSend = useCanSend()
  const t = useMessages(kit)
  const actions = useActions()
  const [text, setText, settle] = useUnfinishedText(
    kit,
    { on: { record: { kind: CLOSE_REQUEST.id, id: request } }, form: "revise" },
    "",
  )
  const send = () => {
    const done = actions.perform(CLOSE_REQUEST_REVISE.id, { text }, { record: request })
    if (!done.ok) {
      actions.showToast({ kind: "warn", message: kit.message("Could not send") })
      return
    }
    settle()
    onDone()
  }
  const cancel = () => {
    setText("")
    settle()
    onDone()
  }
  return (
    <div className={styles.revise}>
      <TextArea
        aria-label={t("Changes to ask")}
        placeholder={t("Changes to ask")}
        value={text}
        onChange={e => setText(e.target.value)}
      />
      <div className={styles.buttons}>
        <ActionButton primary onClick={send} disabled={text.trim() === "" || !canSend}>
          {t("Send revise")}
        </ActionButton>
        <ActionButton onClick={cancel}>{t("Cancel revise")}</ActionButton>
        <small>{t("Revise note")}</small>
      </div>
    </div>
  )
}
