// プロジェクト用語集のページのビュー: 題の行に名前と、見せている用語集を隠す（Off にする）スイッチと、その左に確認待ちの用語提案の数。続けて、分類ごとの用語の表（列は用語・意味）と、
// 「使わない言葉」の一覧（語（代わりの案内）を「・」でつなぐ）。書ける者（利用者）には、用語の行ごとの ✎（直す・消すダイアログ）と用語を足すボタン、
// 使わない言葉の見出しの右に一覧をまとめて直す ✎ を出す。出すかは、アクションに問う
import { NO_BOOK } from "../../../../plugin-api"
import {
  NO_BACKYARD_ENTRY,
  useActions,
  useAllowedOn,
  useBackyardEntry,
  useMessages,
  useRecords,
  useScreens,
  useShownBook,
  useShownPage,
} from "../../../../plugin-api/ui"
import { EmojiText, Switch } from "../../../base/ui"
import { BANNED_SET, GLOSSARY_SWITCH, TERM_SET } from "../actions"
import { BANNED_DIALOG, TERM_DIALOG } from "../dialogs"
import { bannedOf, isGlossaryPage, NO_CATEGORY, PROJECT_SUBJECT, type Term, termGroupsOf, termsOf } from "../glossary"
import { kit } from "../kit"
import { TERM_PROPOSAL, waitingItems } from "../proposal"
import { TERM_PROPOSALS_SCREEN } from "../screen"
import styles from "./GlossaryView.module.css"
import { MeaningText } from "./MeaningText"

export function GlossaryView() {
  const page = useShownPage()
  if (typeof page !== "object" || !isGlossaryPage(page)) return null
  return <Glossary page={page as Readonly<Record<string, unknown>> & { id: string; title: string }} />
}

function Glossary({ page }: { page: Readonly<Record<string, unknown>> & { id: string; title: string } }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const terms = termsOf(page)
  const banned = bannedOf(page)
  // 書けるか（中身はまだ決まらないので「-」で問う）
  const termWritable = useAllowedOn(TERM_SET.id, { term: "-", meaning: "", category: "" }, { page: page.id }).ok
  const bannedWritable = useAllowedOn(BANNED_SET.id, { banned: [] }, { page: page.id }).ok
  const editTerm = termWritable ? (term?: string) => openDialog(TERM_DIALOG.id, { page: page.id, term }) : undefined
  const editBanned = bannedWritable ? () => openDialog(BANNED_DIALOG.id, { page: page.id }) : undefined
  return (
    <div className={styles.glossary}>
      <div className={styles.column}>
        <div className={styles.head}>
          <h2 className={styles.title}>
            <EmojiText text={page.title} />
          </h2>
          <div className={styles.headRight}>
            <ToDecide />
            <OffSwitch />
          </div>
        </div>
        {terms.length === 0 ? <p className={styles.empty}>{t("No terms yet")}</p> : null}
        {termGroupsOf(terms).map(group => (
          <TermGroup key={group.category} category={group.category} terms={group.terms} onEdit={editTerm} />
        ))}
        {editTerm ? (
          <button type="button" className={styles.add} onClick={() => editTerm()}>
            ＋ {t("Add a term")}
          </button>
        ) : null}
        <div className={`${styles.section} ${styles.sectionHead}`}>
          <h3 className={styles.sectionTitle}>{t("Words not to use")}</h3>
          {editBanned ? (
            <span className={styles.edit}>
              <button
                type="button"
                title={t("Edit words not to use")}
                aria-label={t("Edit words not to use")}
                onClick={editBanned}
              >
                ✎
              </button>
            </span>
          ) : null}
        </div>
        {banned.length === 0 ? (
          <p className={styles.empty}>{t("None")}</p>
        ) : (
          <p className={styles.bannedList}>
            {banned.map(b => (
              <span key={b.id} className={styles.banned}>
                <strong>
                  <EmojiText text={b.word} />
                </strong>
                {b.instead === "" ? null : <EmojiText text={t("({instead})", { instead: b.instead })} />}
              </span>
            ))}
          </p>
        )}
      </div>
    </div>
  )
}

// 分類 1 つの見出しと、その用語の表
function TermGroup({
  category,
  terms,
  onEdit,
}: {
  category: string
  terms: readonly Term[]
  onEdit: ((term: string) => void) | undefined
}) {
  const t = useMessages(kit)
  return (
    <section className={styles.group}>
      <h3 className={styles.category}>{category === NO_CATEGORY ? t("No category") : <EmojiText text={category} />}</h3>
      <table className={styles.table}>
        <thead>
          <tr>
            <th className={styles.term}>{t("Term")}</th>
            <th>{t("Meaning")}</th>
            {onEdit ? <th className={styles.edit} /> : null}
          </tr>
        </thead>
        <tbody>
          {terms.map(term => (
            <tr key={term.id}>
              <td className={styles.term}>
                <EmojiText text={term.term} />
              </td>
              <td className={styles.meaning}>
                <MeaningText text={term.meaning} />
              </td>
              {onEdit ? <EditCell label={t("Edit term")} onEdit={() => onEdit(term.id)} /> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

// 行の右の ✎（書けない者には列ごと出さない）
function EditCell({ label, onEdit }: { label: string; onEdit: () => void }) {
  return (
    <td className={styles.edit}>
      <button type="button" title={label} aria-label={label} onClick={onEdit}>
        ✎
      </button>
    </td>
  )
}

// 見ているプロジェクト情報のブックのプロジェクト（ほかのブックでは「-」）
function useShownProject(): string {
  const book = useShownBook()
  const entry = useBackyardEntry(book)
  return book !== NO_BOOK && entry !== NO_BACKYARD_ENTRY && entry.workKey.subject === PROJECT_SUBJECT
    ? entry.workKey.id
    : "-"
}

// 題の行の「確認待ち N →」: 押すとスクリーン「用語提案」を開く。確認待ちの語が無ければ出さない（ビジターの窓には提案が届かないので出ない）
function ToDecide() {
  const t = useMessages(kit)
  const project = useShownProject()
  const { open } = useScreens()
  const count = waitingItems(useRecords(TERM_PROPOSAL.id, { where: [{ key: "project", eq: project }] })).length
  if (count === 0) return null
  return (
    <button type="button" className={styles.toDecide} onClick={() => open(TERM_PROPOSALS_SCREEN, { project })}>
      {t("To decide {count}", { count })} →
    </button>
  )
}

// 題の行のスイッチ: 見えている用語集なので入っていて、押すと隠す（確かめない）。プロジェクト情報のブックのページで、切り替えられる者にだけ出す
function OffSwitch() {
  const t = useMessages(kit)
  const project = useShownProject()
  const allowed = useAllowedOn(GLOSSARY_SWITCH.id, { project, state: "off" }).ok && project !== "-"
  const { perform } = useActions()
  if (!allowed) return null
  return (
    <Switch
      label={t("Project glossary")}
      checked
      onChange={on => {
        if (!on) perform(GLOSSARY_SWITCH.id, { project, state: "off" })
      }}
    />
  )
}
