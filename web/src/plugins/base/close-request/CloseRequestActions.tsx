// クローズリクエスト郵便の、郵便箱の画面の選んだ郵便の下の行（参加者リストの行の封筒の吹き出しにも同じ物を出す）:
// 尋ねている間は［閉じて OK］（作業の種類が名乗る閉じるアクションを、作業のレコードに行う。確かめは挟まない）。終わった物は、閉じた・取り下げたと時刻を出す
import type { ActionId } from "../../../core/catalog"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { useActions, useAllowedOn, useCoreCatalog } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import own from "../mail/Mail.module.css"
import type { MailActionsProps } from "../mail/slots"
import { CLOSE_REQUEST, closeRequestMailOf, closeWorkActionOf } from "."

export function CloseRequestActions({ mail }: MailActionsProps) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const id = closeRequestMailOf(mail.props)?.request
  const record = useMatomezuState(s => (id === undefined ? undefined : s.records[CLOSE_REQUEST.id]?.[id]))
  const request = CLOSE_REQUEST.record.safeParse(record).data
  if (!request) return null
  if (request.state !== "asking")
    return (
      <p className={own.meta}>
        {t(request.state === "closed" ? "Close request closed" : "Close request withdrawn")}
        {request.settledAt ? (
          <>
            {" · "}
            <time>{new Date(request.settledAt).toLocaleString()}</time>
          </>
        ) : null}
      </p>
    )
  const action = closeWorkActionOf(catalog, request.work)
  if (!action) return null
  return <CloseButton action={action} record={request.work.id} />
}

// ［閉じて OK］: 作業のレコード record に閉じるアクション action を行う（行えないときは押せない）
function CloseButton({ action, record }: { action: string; record: string }) {
  const t = useMessages(kit)
  const actions = useActions()
  // 作業の種類が名乗るアクションは、どれかを型で言えないので、id を言い張る
  const id = action as ActionId
  const allowed = useAllowedOn(id, {} as never, { record }).ok
  const close = () => {
    const done = performLoose(actions.perform)(action, {}, { record })
    if (!done.ok) actions.showToast({ kind: "warn", message: kit.message("Could not close") })
  }
  return (
    <ActionButton primary onClick={close} disabled={!allowed}>
      {t("Close OK")}
    </ActionButton>
  )
}

// 閉じるアクションを id で行う（作業の種類が名乗るアクションは、どれかを型で言えない）
const performLoose = (perform: unknown) =>
  perform as (id: string, args: unknown, on: { record: string }) => { ok: boolean }
