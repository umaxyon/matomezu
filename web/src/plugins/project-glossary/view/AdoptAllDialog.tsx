// 全部採用の確認ダイアログ: 提案の確認待ちの語を並べ、「採用する」で全部採用する。1 語でも採用できなければ、どれも採用せずにその語を知らせる。
// 開いている間は提案に編集ロックを掛ける（見せた語と採用する語を同じにする）。提案が決まったか相談中になったら閉じる
import { useEffect, useState } from "react"
import type { MessageKey } from "../../../plugin-api"
import {
  type DialogProps,
  useActions,
  useAllowedOn,
  useCoreCatalog,
  useMessages,
  useRecords,
} from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import { ActionButton, Dialog, EmojiText, Problem, TextAround, useCanSend, useRecordEditLock } from "../../base/ui"
import type { AdoptAllDialogArgs } from "../dialogs"
import { kit } from "../kit"
import { consulting, TERM_PROPOSAL, waiting, wordOf } from "../proposal"
import { TERM_ADOPT_ALL, unadoptableWord } from "../proposal-actions"
import { ChangeBadge } from "./ProposalMarks"
import styles from "./ProposalsScreen.module.css"
import { useGlossaryOf } from "./use-glossary"

export function AdoptAllDialog({ args, onClose }: DialogProps<AdoptAllDialogArgs>) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { performConfirmed } = useActions()
  const page = useGlossaryOf(args.project)
  const proposal = useRecords(TERM_PROPOSAL.id, { where: [{ key: "project", eq: args.project }] }).find(
    p => p.id === args.proposal,
  )
  const [refused, setRefused] = useState<{ key: MessageKey; word?: string } | null>(null)
  const [sending, setSending] = useState(false)
  const canSend = useCanSend()
  const allowed = useAllowedOn(TERM_ADOPT_ALL.id, { proposal: args.proposal }).ok
  const over = proposal === undefined || consulting(proposal)
  useRecordEditLock(TERM_PROPOSAL.id, over ? [] : [args.proposal])
  useEffect(() => {
    if (over) onClose()
  }, [over, onClose])
  if (over) return null
  const items = proposal.items.filter(waiting)
  const adopt = async () => {
    setRefused(null)
    setSending(true)
    const done = await performConfirmed(TERM_ADOPT_ALL.id, { proposal: proposal.id })
    setSending(false)
    if (done.ok) {
      onClose()
      return
    }
    const key = refusalMessage(catalog, done, kit.message("Could not write"))
    const word = page ? unadoptableWord(page, proposal) : undefined
    setRefused(word === undefined ? { key } : { key, word })
  }
  return (
    <Dialog
      title={t("Adopt all {count}", { count: items.length })}
      width={480}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton primary disabled={!canSend || !allowed || sending || !page} onClick={adopt}>
            {t("Adopt")}
          </ActionButton>
        </>
      }
    >
      <ul className={styles.adopted}>
        {items.map(i => (
          <li key={i.id}>
            <ChangeBadge change={i.change} />
            <span className={styles.text}>
              <EmojiText text={wordOf(i)} />
            </span>
          </li>
        ))}
      </ul>
      {refused ? (
        <Problem>
          {refused.word === undefined ? (
            t(refused.key)
          ) : (
            <TextAround text={t("{word}: {problem}", { problem: t(refused.key) })} part="word">
              <EmojiText text={refused.word} />
            </TextAround>
          )}
        </Problem>
      ) : null}
    </Dialog>
  )
}
