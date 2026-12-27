// 許しを求める提案（ask.ts）の、郵便箱の画面の下の行: AI が書いた理由・変わる所（今の値と変えたあとの値の行の違い）・断る理由の入力と、
// ［断る］［この 1 回を許す］。許すと、確かめ・乗せたアクション・「許した」を待たずに続けて行う（同じアクションバルクなので、全部書くか全部断る。確かめが先なので、
// 送ったあとに変わっていれば何も行わない）。行えなければ失敗と残し、トーストで知らせる。直している最中と断られたときだけは残さず、あとで押し直せる
import { useState } from "react"
import { hunksOf } from "../../../core/line-match"
import { useMessages, useT } from "../../../ui/i18n"
import { useUnfinishedText } from "../../../ui/unfinished-hooks"
import { useActions, useAllowedOn, useCoreCatalog, useSettings } from "../../../ui/view-hooks"
import { ActionButton, controlClass } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import { dateTimeText } from "../utils/shown-time"
import { useCanSend } from "../window-io/hooks"
import styles from "./AskActions.module.css"
import { PROPOSAL_CHECK } from "./ask"
import own from "./Mail.module.css"
import { MailBody } from "./MailBody"
import type { ProposedChange, ProposedText } from "./proposable"
import { PROPOSAL_CHANGED, PROPOSAL_OUTDATED, PROPOSAL_SETTLE } from "./proposal"
import { type AskProps, askOutdated, DECLINE_REASON_MAX } from "./proposal-props"
import type { MailActionsProps } from "./slots"
import { MAIL } from "./subject"

export function AskActions({ mail, props }: MailActionsProps & { props: AskProps }) {
  const t = useMessages(kit)
  const textOf = useProposedText()
  const changes = props.proposed.flatMap(p => ("follows" in p ? [] : [p]))
  const follows = props.proposed.flatMap(p => ("follows" in p ? [p] : []))
  return (
    <div className={styles.ask}>
      <section>
        <h4 className={styles.label}>{t("Why the AI asks")}</h4>
        <div className={styles.why}>
          <MailBody text={props.body} of={mail.id} />
        </div>
      </section>
      <section>
        <h4 className={styles.label}>{t("What changes")}</h4>
        {changes.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 送った時に決まり、並べ替わらない
          <Change key={i} change={p} />
        ))}
      </section>
      {follows.length > 0 && (
        <section>
          <h4 className={styles.label}>{t("What happens along with it")}</h4>
          <ul className={styles.follows}>
            {follows.map((f, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 送った時に決まり、並べ替わらない
              <li key={i}>{textOf(f.follows)}</li>
            ))}
          </ul>
        </section>
      )}
      <Decide mail={mail} props={props} />
    </div>
  )
}

// 変わる所の字を、利用者の言語で組む関数
function useProposedText(): (text: ProposedText) => string {
  const translate = useT()
  const word = (w: Exclude<ProposedText, { list: unknown } | { color: unknown }>) =>
    "text" in w ? w.text : translate(w.message as never, "params" in w ? w.params : {})
  return text => ("list" in text ? text.list.map(word).join(" / ") : "color" in text ? word(text.label) : word(text))
}

// 色の値なら、色見本の塗り
const swatch = (text: ProposedText) => ("color" in text ? `var(--skin-palette-${text.color})` : undefined)

// 変わる所 1 つ: どこかの道と、行の違い（変わらない行も出して、文の全部を見せる）
function Change({ change }: { change: ProposedChange }) {
  const t = useMessages(kit)
  const textOf = useProposedText()
  const linesOf = (text: ProposedText) => {
    const shown = textOf(text)
    return shown === "" ? [] : shown.split("\n")
  }
  const before = linesOf(change.before)
  const after = linesOf(change.after)
  const swatchOf = { same: undefined, removed: swatch(change.before), added: swatch(change.after) }
  const rows: { kind: "same" | "removed" | "added"; text: string }[] = []
  let at = 0
  for (const h of hunksOf(before, after)) {
    for (const text of before.slice(at, h.start)) rows.push({ kind: "same", text })
    for (const text of before.slice(h.start, h.end)) rows.push({ kind: "removed", text })
    for (const text of h.lines) rows.push({ kind: "added", text })
    at = h.end
  }
  for (const text of before.slice(at)) rows.push({ kind: "same", text })
  if (before.length === 0) rows.unshift({ kind: "removed", text: t("Empty value") })
  if (after.length === 0) rows.push({ kind: "added", text: t("Empty value") })
  return (
    <div className={styles.change}>
      <p className={styles.where}>{change.where.map(textOf).join(" > ")}</p>
      <div>
        {rows.map((r, i) => {
          const Tag = r.kind === "removed" ? "del" : r.kind === "added" ? "ins" : "span"
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: 同じ字の行が並ぶことがあり、並べ替わらない
            <Tag key={i} className={styles.line} data-kind={r.kind}>
              {swatchOf[r.kind] && <span className={styles.swatch} style={{ background: swatchOf[r.kind] }} />}
              {r.text}
            </Tag>
          )
        })}
      </div>
    </div>
  )
}

// 決める所（決まっていれば、その結果と時刻）
function Decide({ mail, props }: MailActionsProps & { props: AskProps }) {
  const { lang } = useSettings()
  const t = useMessages(kit)
  const actions = useActions()
  const catalog = useCoreCatalog()
  // 書きかけ置き場にも預ける（読み直しても、同じ郵便を開くと戻る）
  const at = { on: { record: { kind: MAIL.id, id: mail.id } }, form: "decline-reason" }
  const [reason, setReason, settleReason] = useUnfinishedText(kit, at, "")
  const [asking, setAsking] = useState(false)
  const { action, args, on } = props.asked
  const canSend = useCanSend()
  const applicable = useAllowedOn(action as never, args as never, on as never).ok
  const settled = props.appliedAt
    ? { title: t("Change allowed"), at: props.appliedAt }
    : props.declinedAt
      ? { title: t("Change declined"), at: props.declinedAt }
      : props.failedAt
        ? { title: t("Could not apply"), at: props.failedAt }
        : undefined
  if (settled)
    return (
      <div>
        <p className={own.meta}>
          {settled.title} · <time>{dateTimeText(settled.at, lang)}</time>
        </p>
        {props.reason && <p className={own.body}>{props.reason}</p>}
      </div>
    )
  const outdated = askOutdated(catalog, props.defVersions)
  const target = { record: mail.id }

  const allow = async () => {
    setAsking(true)
    const checked = actions.perform(PROPOSAL_CHECK.id, { change: props.asked }, target)
    const ran = checked.ok ? actions.performById(action, args, on) : checked
    const done = ran.ok ? await actions.performConfirmed(PROPOSAL_SETTLE.id, { outcome: "applied" }, target) : ran
    setAsking(false)
    if (done.ok) return settleReason()
    if (done.reason === "being-edited") {
      actions.showToast({
        kind: "warn",
        message: kit.message("It is being edited"),
        detail: { message: kit.message("Allow after finishing the edit") },
      })
      return
    }
    const kind = "kind" in done ? done.kind : undefined
    const changed = kind === PROPOSAL_CHANGED || kind === PROPOSAL_OUTDATED
    actions.perform(PROPOSAL_SETTLE.id, { outcome: "failed", failedBecause: changed ? "changed" : "refused" }, target)
    actions.showToast({
      kind: "warn",
      message: kit.message("Could not apply"),
      detail: { message: changed ? kit.message("Changed after it was sent") : kit.message("The change was refused") },
    })
  }
  const decline = () => {
    const written = reason.trim()
    const done = actions.perform(
      PROPOSAL_SETTLE.id,
      { outcome: "declined", ...(written ? { reason: written } : {}) },
      target,
    )
    if (done.ok) settleReason()
  }
  return (
    <div className={styles.decide}>
      {outdated && <p className={own.meta}>{t("The plugins were updated, so this proposal cannot be used")}</p>}
      <TextField
        className={controlClass}
        aria-label={t("Reason to decline a change")}
        placeholder={t("Reason to decline a change")}
        maxLength={DECLINE_REASON_MAX}
        value={reason}
        onChange={e => setReason(e.target.value)}
      />
      <div className={styles.choices}>
        <ActionButton disabled={asking || !canSend} onClick={decline}>
          {t("Decline the change")}
        </ActionButton>
        <ActionButton primary disabled={asking || outdated || !applicable || !canSend} onClick={() => void allow()}>
          {t("Allow this change once")}
        </ActionButton>
      </div>
    </div>
  )
}
