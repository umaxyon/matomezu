// スクリーン「用語提案」を描く: 帯（題・道具の切り替え・閉じる）の下に、左は確認待ちの語の一覧（古い順。同じ提案の語を、課題の題と全部採用のボタンの下にまとめる）、右は選んだ語（ProposalDetail.tsx）。確認待ちが無ければ、その旨と用語集を開くリンク（用語集が Off なら出さない）。
// 選んだ語が決まって一覧から消えると、その場所に来た次の語を選ぶ（末尾だったら 1 つ前）。
// そうして語が入れ替わった直後と、AI が相談に答えた直後は、右を押せなくする（二度押しの 2 回目で、次の語まで決めないため）。
// そのプロジェクトの未開封の用語提案郵便が在れば、見せている間に回答中にする（届いた郵便も）
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useActions, useAllowedOn, useMessages, useRecords, useScreen, useScreens } from "../../../plugin-api/ui"
import { MAIL } from "../../base"
import {
  ActionButton,
  EmojiText,
  IconButton,
  ScreenRegion,
  ToolSwitch,
  useAnchorsScroll,
  useShowBook,
} from "../../base/ui"
import { ADOPT_ALL_DIALOG } from "../dialogs"
import { kit } from "../kit"
import { consulting, TERM_PROPOSAL, type TermProposal, waitingItems, wordOf } from "../proposal"
import { TERM_ADOPT_ALL, TERM_PROPOSALS_OPENED } from "../proposal-actions"
import { unopenedMailsOf } from "../proposal-mail"
import { TERM_PROPOSALS_SCREEN } from "../screen"
import { ConsultingBand } from "./Consults"
import { type DetailMode, ProposalDetail } from "./ProposalDetail"
import { ChangeBadge, SourceFace } from "./ProposalMarks"
import styles from "./ProposalsScreen.module.css"
import { useGlossaryPageOf } from "./use-glossary"

// 語が入れ替わってから、右を押せなくしておく時間（ミリ秒。ダブルクリックの間隔）
const PAUSE_MS = 500

// 提案の確認待ちの count 語を全部採用するかを確かめるダイアログを開くボタン（相談中と、書いている途中の語が在る間は押せない）
function AdoptAllButton({ proposal, count, writing }: { proposal: TermProposal; count: number; writing: boolean }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const allowed = useAllowedOn(TERM_ADOPT_ALL.id, { proposal: proposal.id }).ok
  return (
    <ActionButton
      disabled={!allowed || consulting(proposal) || writing}
      onClick={() => openDialog(ADOPT_ALL_DIALOG.id, { project: proposal.project, proposal: proposal.id })}
    >
      {t("Adopt all {count}", { count })}
    </ActionButton>
  )
}

// プロジェクト project の未開封の用語提案郵便が在る間、回答中にする
function useMarkOpened(project: string) {
  const { perform } = useActions()
  const unopened = unopenedMailsOf(useRecords(MAIL.id, { where: [] }), project).length > 0
  useEffect(() => {
    if (unopened) perform(TERM_PROPOSALS_OPENED.id, { project })
  }, [unopened, project, perform])
}

export function ProposalsScreen() {
  const t = useMessages(kit)
  const { project } = useScreen(TERM_PROPOSALS_SCREEN).props
  useMarkOpened(project)
  const { close } = useScreens()
  const { book, page } = useGlossaryPageOf(project)
  const shower = useShowBook()
  const rows = waitingItems(useRecords(TERM_PROPOSAL.id, { where: [{ key: "project", eq: project }] })).map(r => ({
    ...r,
    key: `${r.proposal.id}:${r.item.id}`,
    answers: (r.item.consults ?? []).filter(c => c.state === "answered").length,
  }))
  type Row = (typeof rows)[number]
  const groups = rows
    .filter((r, i) => r.proposal.id !== rows[i - 1]?.proposal.id)
    .map(({ proposal }) => ({ proposal, rows: rows.filter(r => r.proposal.id === proposal.id) }))
  const [modes, setModes] = useState<Readonly<Record<string, DetailMode>>>({})
  // AI が答えた語は、前の入力Form と書きかけを引き継がない（AI が語を差し替えることがある）。相談中は入力Form を出さない
  const draftOf = (r: Row) => `${r.key}:${r.answers}`
  const modeOf = (r: Row): DetailMode => (consulting(r.proposal) ? "read" : (modes[draftOf(r)] ?? "read"))
  const writingIn = (proposal: string) => rows.some(r => r.proposal.id === proposal && modeOf(r) !== "read")
  const listScroll = useAnchorsScroll(kit.name("term-proposal-list"))
  const scroll = useAnchorsScroll(kit.name("term-proposal-details")) // 中の物の伝言や印を、スクロールで見えている所だけに出す
  const [picked, setPicked] = useState({ key: "", index: 0, answers: 0, paused: false })
  const found = rows.findIndex(r => r.key === picked.key)
  const index = found >= 0 ? found : Math.min(picked.index, rows.length - 1)
  const selected = rows[index]
  // 選んでいる語とその場所を覚える（消えたときに、場所で次の語を選ぶ）
  const answered = selected?.answers !== picked.answers
  if (selected && (selected.key !== picked.key || index !== picked.index || answered))
    setPicked({
      key: selected.key,
      index,
      answers: selected.answers,
      paused: found >= 0 ? picked.paused || answered : picked.key !== "",
    })
  const { key, paused } = picked
  const details = useRef<HTMLDivElement | null>(null)
  const detailsRef = useCallback(
    (el: HTMLDivElement | null) => {
      details.current = el
      return scroll(el)
    },
    [scroll],
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies(key): 語が替わったら、下まで送ってあっても頭から見せる
  useLayoutEffect(() => {
    details.current?.scrollTo({ top: 0 })
  }, [key])
  // biome-ignore lint/correctness/useExhaustiveDependencies(key): 続けて入れ替わったら、測り直す
  useEffect(() => {
    if (!paused) return
    const timer = setTimeout(() => setPicked(now => ({ ...now, paused: false })), PAUSE_MS)
    return () => clearTimeout(timer)
  }, [key, paused])
  return (
    <div className={styles.screen}>
      <div className={styles.band}>
        <h2 className={styles.title}>{t("Term proposals")}</h2>
        {/* 右上にはしおりがぶら下がるので、切り替えは題の右に置く */}
        <div className={styles.tools}>
          <ToolSwitch tipSide="below" tipAlign="start" />
        </div>
        <IconButton label={t("Close")} onClick={close}>
          ×
        </IconButton>
      </div>
      {selected ? (
        <div className={styles.body}>
          <nav ref={listScroll} className={styles.list} aria-label={t("To decide {count}", { count: rows.length })}>
            <h3 className={styles.heading}>{t("To decide {count}", { count: rows.length })}</h3>
            {groups.map(group => (
              <section key={group.proposal.id} className={styles.group}>
                <div className={styles.groupTitle}>
                  <SourceFace proposal={group.proposal} size={20} />
                  <EmojiText
                    text={
                      group.proposal.work
                        ? [group.proposal.work, group.proposal.workName ?? ""].join(" ").trim()
                        : group.proposal.from
                    }
                  />
                </div>
                {group.rows.length > 1 ? (
                  <AdoptAllButton
                    proposal={group.proposal}
                    count={group.rows.length}
                    writing={writingIn(group.proposal.id)}
                  />
                ) : null}
                <div className={styles.rows}>
                  {group.rows.map(r => (
                    <button
                      key={r.key}
                      type="button"
                      className={styles.row}
                      aria-current={r === selected}
                      onClick={() =>
                        setPicked({ key: r.key, index: rows.indexOf(r), answers: r.answers, paused: false })
                      }
                    >
                      <ChangeBadge change={r.item.change} />
                      <span className={styles.text}>
                        <EmojiText text={wordOf(r.item)} />
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </nav>
          <div ref={detailsRef} className={styles.details}>
            <ScreenRegion name={kit.name(`term-proposal-${selected.proposal.id}-${selected.item.id}`)}>
              {consulting(selected.proposal) ? <ConsultingBand proposal={selected.proposal} /> : null}
              <fieldset className={styles.cards} disabled={paused}>
                {rows.map(r => (
                  <ProposalDetail
                    key={r.key}
                    proposal={r.proposal}
                    item={r.item}
                    page={page}
                    others={rows.filter(o => o !== r).map(o => ({ word: wordOf(o.item), from: o.proposal.from }))}
                    shown={r === selected}
                    mode={modeOf(r)}
                    onMode={mode => setModes(now => ({ ...now, [draftOf(r)]: mode }))}
                    draft={`${r.item.id}:${r.answers}`}
                    writing={writingIn(r.proposal.id)}
                  />
                ))}
              </fieldset>
            </ScreenRegion>
          </div>
        </div>
      ) : (
        <div className={styles.none}>
          <p className={styles.noneText}>{t("Nothing to decide")}</p>
          {/* 決め終えたあと、用語集へ移るため。用語集が Off（隠しページ）なら出さない */}
          {book !== undefined && page !== undefined && (
            <button type="button" className={styles.link} onClick={() => shower.full(book, page.id)}>
              {t("Project glossary")}
            </button>
          )}
          {/* 決め終えたあと、帯の × まで手を動かさずに閉じるため。用語集が Off でも出す */}
          <button type="button" className={styles.link} onClick={close}>
            {t("Close")}
          </button>
        </div>
      )}
    </div>
  )
}
