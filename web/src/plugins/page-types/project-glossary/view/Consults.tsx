// 用語提案の相談の見た目: 語のカードの、利用者の相談と AI の答えの並び（base の相談の並びに、提案した AI の顔を渡す）と、相談中の帯（頼むのをやめるボタン）
import { useActions, useAllowedOn, useMessages } from "../../../../plugin-api/ui"
import { consultCopyOf, NOT_CONSULT_ANNOTATION } from "../../../base"
import { ActionButton, ConsultThread, type ThreadConsult, useRecordAnnotationsOf } from "../../../base/ui"
import { TERM_CONSULT_STOP } from "../consult"
import { kit } from "../kit"
import { type ProposalItem, TERM_PROPOSAL, type TermProposal } from "../proposal"
import { SourceFace } from "./ProposalMarks"
import styles from "./ProposalsScreen.module.css"

export function Consults({ proposal, item }: { proposal: TermProposal; item: ProposalItem }) {
  const t = useMessages(kit)
  // 伝言が在る間は今の伝言の中身を出す（AI が読む前に利用者が直すことがある）。消えたら、送ったときの写し
  const notes = useRecordAnnotationsOf(TERM_PROPOSAL.id, proposal.id, "@matomezu/base:note")
  if (!item.consults) return null
  const consults = item.consults.map((c): ThreadConsult => {
    const note = notes.find(n => n.id === c.note)
    const copy = note ? consultCopyOf(note) : NOT_CONSULT_ANNOTATION
    const { text, images } = copy === NOT_CONSULT_ANNOTATION ? { text: c.text, images: c.images ?? [] } : copy
    const replies =
      c.answer === undefined ? [] : [{ text: c.answer, ...(c.continueIn ? { continueIn: c.continueIn } : {}) }]
    return { text, ...(images.length > 0 ? { images: [...images] } : {}), replies }
  })
  return (
    <ConsultThread
      consults={consults}
      face={<SourceFace proposal={proposal} size={24} />}
      pointed={t("Pointed at this term")}
    />
  )
}

export function ConsultingBand({ proposal }: { proposal: TermProposal }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const canStop = useAllowedOn(TERM_CONSULT_STOP.id, {}, { record: proposal.id }).ok
  return (
    <div className={styles.consulting} role="status">
      <span>{t("🐦 You are asking the AI. You can decide when it answers")}</span>
      <ActionButton disabled={!canStop} onClick={() => perform(TERM_CONSULT_STOP.id, {}, { record: proposal.id })}>
        {t("Stop asking")}
      </ActionButton>
    </div>
  )
}
