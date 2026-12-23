// 郵便箱の画面で選んだ変更提案郵便の下のボタン（行き先のボタンは base が並べる）: 反映（proposal-apply を行い、常駐の答えを待つ。行えなければ押せない）。反映できたら反映したと残す（郵便箱は閉じない）。どこかの窓で当たる物を直していたら断られ（being-edited）、
// トーストで知らせて郵便は残す（直し終えてから押せる）。送ったあとに当たる物が変わっていた・変更が断られたなら、失敗したと残してトーストで知らせ、反映は押せなくなる。
// 反映した・失敗した郵便は、ボタンを出さずに、その時刻を出す

import { useMessages } from "../../../ui/i18n"
import { useReadState } from "../../../ui/store-context"
import { useActions, useAllowedOn, useCoreCatalog, useSettings } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { dateTimeText } from "../utils/shown-time"
import { AskActions } from "./AskActions"
import own from "./Mail.module.css"
import { PROPOSAL_APPLY, PROPOSAL_SETTLE, proposalChanged, snapshotIds } from "./proposal"
import { isAsk, outdated, type ProposalProps, proposalOf } from "./proposal-props"
import type { MailActionsProps } from "./slots"

// 許しを求める提案は AskActions が描く。形の合わない郵便（郵便箱には残る）には、ボタンを出さない
export function ProposalActions(at: MailActionsProps) {
  const props = proposalOf(at.mail)
  if (!props) return null
  return isAsk(props) ? <AskActions {...at} props={props} /> : <Proposal {...at} props={props} />
}

function Proposal({ mail, props }: MailActionsProps & { props: ProposalProps }) {
  const { lang } = useSettings()
  const t = useMessages(kit)
  const actions = useActions()
  const read = useReadState()
  const catalog = useCoreCatalog()
  const applyArgs = {
    ...(props.page ? { page: props.page } : {}),
    changes: props.changes,
    snapshot: props.snapshot,
    ...(props.defVersions ? { defVersions: props.defVersions } : {}),
  }
  // 反映を行えなければ（ブックのロック中など）、反映を押せなくする
  const applicable = useAllowedOn(PROPOSAL_APPLY.id, applyArgs, { book: props.book }).ok
  if (props.appliedAt)
    return (
      <p className={own.meta}>
        {t("Applied")} · <time>{dateTimeText(props.appliedAt, lang)}</time>
      </p>
    )
  if (props.failedAt)
    return (
      <p className={own.meta}>
        {t("Could not apply")} · <time>{dateTimeText(props.failedAt, lang)}</time>
      </p>
    )
  // 送ったあとにプラグインの定義の版が変わった提案は使えない（郵便は書き換えず、消すまで残る）
  if (outdated(catalog, props.defVersions))
    return <p className={own.meta}>{t("The plugins were updated, so this proposal cannot be used")}</p>
  // 反映と「反映した」は、待たずに続けて行う（同じアクションバルクなので、常駐は両方を 1 回で書くか、両方を断る。反映への常駐の答えは「反映した」の performConfirmed で待つ）。
  // ここはまだ反映も失敗もしていない郵便のときだけ描くので、反映が画面で通れば「反映した」も画面で通る
  const apply = async () => {
    const applied = actions.perform(PROPOSAL_APPLY.id, applyArgs, { book: props.book })
    const done = applied.ok
      ? await actions.performConfirmed(PROPOSAL_SETTLE.id, { outcome: "applied" }, { record: mail.id })
      : applied
    if (done.ok) return
    if (done.reason === "being-edited") {
      actions.showToast({
        kind: "warn",
        message: kit.message("It is being edited"),
        detail: { message: kit.message("Apply after finishing the edit") },
      })
      return
    }
    // 郵便箱はステージの外なので、宛先のブックの中身は一時に取ってから比べる
    actions.withContentsOf([props.book], () => {
      const book = read().books[props.book]
      const changed = book ? proposalChanged(book, props.snapshot) : snapshotIds(props.snapshot)
      actions.perform(PROPOSAL_SETTLE.id, { outcome: "failed", changed }, { record: mail.id })
      actions.showToast({
        kind: "warn",
        message: kit.message("Could not apply"),
        detail: {
          message: changed.length > 0 ? kit.message("Changed after it was sent") : kit.message("A change was refused"),
        },
      })
    })
  }
  return (
    <ActionButton primary onClick={() => void apply()} disabled={!applicable}>
      {t("Apply")}
    </ActionButton>
  )
}
