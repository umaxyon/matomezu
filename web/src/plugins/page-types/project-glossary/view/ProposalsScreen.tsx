// スクリーン「用語提案」を描く: 帯（題と閉じる）の下に、左は確認待ちの語の一覧（古い順。同じ提案の語を、出したワークルームと作業の下にまとめる）、右は選んだ語（ProposalDetail.tsx）。
// 選んだ語が決まって一覧から消えると、その場所に来た次の語を選ぶ（末尾だったら 1 つ前）。
// そうして語が入れ替わった直後は、右を押せなくする（二度押しの 2 回目で、次の語まで決めないため）
import { Fragment, useEffect, useState } from "react"
import { NO_BOOK, pagesOf } from "../../../../plugin-api"
import {
  NO_BACKYARD_BOOK,
  useActions,
  useAllowedOn,
  useBackyardBook,
  useBookById,
  useMessages,
  useRecords,
  useScreen,
  useScreens,
} from "../../../../plugin-api/ui"
import { EmojiText, IconButton } from "../../../base/ui"
import { isGlossaryPage, PROJECT_INFO_BACKYARD, PROJECT_SUBJECT } from "../glossary"
import { kit } from "../kit"
import { TERM_PROPOSAL, waitingItems, wordOf } from "../proposal"
import { TERM_ADOPT, TERM_ADOPT_ALL, TERM_DECLINE } from "../proposal-actions"
import { TERM_PROPOSALS_SCREEN } from "../screen"
import { ChangeBadge, type DetailMode, ProposalDetail, SourceFace } from "./ProposalDetail"
import styles from "./ProposalsScreen.module.css"

// 語が入れ替わってから、右を押せなくしておく時間（ミリ秒。ダブルクリックの間隔）
const PAUSE_MS = 500

// プロジェクト project の用語集のページ（中身が届くまでと、無ければ undefined）。描いている間、ブックの中身を持つ
function useGlossaryOf(project: string): Readonly<Record<string, unknown>> | undefined {
  const book = useBackyardBook(PROJECT_INFO_BACKYARD, { subject: PROJECT_SUBJECT, id: project })
  const { holdContents } = useActions()
  useEffect(() => (book === NO_BACKYARD_BOOK ? undefined : holdContents([book])), [book, holdContents])
  const shown = useBookById(book)
  return shown === NO_BOOK
    ? undefined
    : (pagesOf(shown).find(isGlossaryPage) as Readonly<Record<string, unknown>> | undefined)
}

export function ProposalsScreen() {
  const t = useMessages(kit)
  const { project } = useScreen(TERM_PROPOSALS_SCREEN).props
  const { close } = useScreens()
  const page = useGlossaryOf(project)
  const rows = waitingItems(useRecords(TERM_PROPOSAL.id, { where: [{ key: "project", eq: project }] })).map(r => ({
    ...r,
    key: `${r.proposal.id}:${r.item.id}`,
  }))
  const [modes, setModes] = useState<Readonly<Record<string, DetailMode>>>({})
  const modeOf = (key: string): DetailMode => modes[key] ?? "read"
  const [picked, setPicked] = useState({ key: "", index: 0, paused: false })
  const found = rows.findIndex(r => r.key === picked.key)
  const index = found >= 0 ? found : Math.min(picked.index, rows.length - 1)
  const selected = rows[index]
  // 選んでいる語とその場所を覚える（消えたときに、場所で次の語を選ぶ）
  if (selected && (selected.key !== picked.key || index !== picked.index))
    setPicked({ key: selected.key, index, paused: found >= 0 ? picked.paused : picked.key !== "" })
  const proposal = selected?.proposal.id ?? "-"
  const item = selected?.item.id ?? "-"
  const allowed = {
    adopt: useAllowedOn(TERM_ADOPT.id, { proposal, item }).ok,
    adoptAll: useAllowedOn(TERM_ADOPT_ALL.id, { proposal }).ok,
    decline: useAllowedOn(TERM_DECLINE.id, { item, reason: "" }, { record: proposal }).ok,
  }
  const { key, paused } = picked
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
        <IconButton label={t("Close")} onClick={close}>
          ×
        </IconButton>
      </div>
      {selected ? (
        <div className={styles.body}>
          <nav className={styles.list} aria-label={t("To decide {count}", { count: rows.length })}>
            <h3 className={styles.heading}>{t("To decide {count}", { count: rows.length })}</h3>
            {rows.map((r, i) => (
              <Fragment key={r.key}>
                {r.proposal.id === rows[i - 1]?.proposal.id ? null : (
                  <div className={styles.group}>
                    <SourceFace proposal={r.proposal} size={20} />
                    <EmojiText
                      text={
                        r.proposal.work
                          ? t("{from}, {work}", { from: r.proposal.from, work: r.proposal.work })
                          : r.proposal.from
                      }
                    />
                  </div>
                )}
                <button
                  type="button"
                  className={styles.row}
                  aria-current={r === selected}
                  onClick={() => setPicked({ key: r.key, index: i, paused: false })}
                >
                  <ChangeBadge change={r.item.change} />
                  <span className={styles.text}>
                    <EmojiText text={wordOf(r.item)} />
                  </span>
                </button>
              </Fragment>
            ))}
          </nav>
          <fieldset className={styles.details} disabled={paused}>
            {rows.map(r => (
              <ProposalDetail
                key={r.key}
                proposal={r.proposal}
                item={r.item}
                page={page}
                others={rows.filter(o => o !== r).map(o => ({ word: wordOf(o.item), from: o.proposal.from }))}
                shown={r === selected}
                allowed={allowed}
                mode={modeOf(r.key)}
                onMode={mode => setModes(now => ({ ...now, [r.key]: mode }))}
                writing={rows.some(o => o.proposal.id === r.proposal.id && modeOf(o.key) !== "read")}
              />
            ))}
          </fieldset>
        </div>
      ) : (
        <p className={styles.none}>{t("Nothing to decide")}</p>
      )}
    </div>
  )
}
