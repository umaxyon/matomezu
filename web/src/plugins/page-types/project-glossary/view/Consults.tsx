// 用語提案の相談の見た目: 語のカードの、利用者の相談（右）と AI の答え（左に鳥の顔）の並びと、相談中の帯（頼むのをやめるボタン）
import { useActions, useAllowedOn, useMessages } from "../../../../plugin-api/ui"
import { ActionButton, EmojiText, ImageThumbs, useRecordAnnotationsOf } from "../../../base/ui"
import { NoteCopy, TERM_CONSULT_STOP } from "../consult"
import { kit } from "../kit"
import { type ProposalItem, TERM_PROPOSAL, type TermProposal } from "../proposal"
import { SourceFace } from "./ProposalDetail"
import styles from "./ProposalsScreen.module.css"

export function Consults({ proposal, item }: { proposal: TermProposal; item: ProposalItem }) {
  const t = useMessages(kit)
  // 伝言が在る間は今の伝言の中身を出す（AI が読む前に利用者が直すことがある）。消えたら、送ったときの写し
  const notes = useRecordAnnotationsOf(TERM_PROPOSAL.id, proposal.id, "@matomezu/base:note")
  if (!item.consults) return null
  const consults = item.consults.map(c => {
    const note = notes.find(n => n.id === c.note)
    const { text, images } = note ? NoteCopy.parse(note.props) : c
    return { text, images, answer: c.answer }
  })
  return (
    <div className={styles.part}>
      <h4 className={styles.label}>{t("Consultation")}</h4>
      {consults.map((c, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 同じ伝言を送り直すと、同じ id の相談が 2 つ並ぶ
        <div key={i} className={styles.consult}>
          <div className={styles.asked}>
            {c.text === "" && !c.images ? t("Pointed at this term") : <EmojiText text={c.text} />}
            {c.images ? <ImageThumbs images={c.images} /> : null}
          </div>
          {c.answer === undefined ? null : (
            <div className={styles.answer}>
              <SourceFace proposal={proposal} size={24} />
              <div className={styles.answerText}>
                <EmojiText text={c.answer} />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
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
