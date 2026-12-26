// プロジェクト用語集。用語と使わない言葉を切り替え、分類と検索で表示だけを絞る。
import { useMemo, useState } from "react"
import { NO_BOOK } from "../../../plugin-api"
import {
  NO_BACKYARD_ENTRY,
  PROBE_ARG,
  useActions,
  useAllowedOn,
  useBackyardEntry,
  useMessages,
  useSettings,
  useShownBook,
  useShownPage,
} from "../../../plugin-api/ui"
import { BarButton, EmojiText, TextField } from "../../base/ui"
import { BANNED_SET, CATEGORY_RENAME, TERM_SET } from "../actions"
import { BANNED_DIALOG, RENAME_DIALOG, TERM_DIALOG } from "../dialogs"
import {
  type Banned,
  bannedOf,
  isGlossaryPage,
  NO_CATEGORY,
  PROJECT_SUBJECT,
  type Term,
  termGroupsOf,
  termsOf,
} from "../glossary"
import { kit } from "../kit"
import styles from "./GlossaryView.module.css"
import { MeaningText } from "./MeaningText"
import { useExportGlossary, useOpenProposals, useWaitingCount } from "./use-glossary"

export function GlossaryView() {
  const page = useShownPage()
  if (typeof page !== "object" || !isGlossaryPage(page)) return null
  return <Glossary key={page.id} page={page as Readonly<Record<string, unknown>> & { id: string; title: string }} />
}

type Tab = { id: string; label: string; count: number }
function Tabs({
  items,
  selected,
  choose,
  vertical = false,
}: {
  items: Tab[]
  selected: number
  choose: (index: number) => void
  vertical?: boolean
}) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  return (
    <div
      className={vertical ? styles.vertical : styles.tabs}
      role="tablist"
      aria-label={t(vertical ? "Category" : "Project glossary")}
      aria-orientation={vertical ? "vertical" : "horizontal"}
    >
      {items.map(({ id, label, count }, i) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={selected === i}
          tabIndex={selected === i ? 0 : -1}
          onClick={() => choose(i)}
          onKeyDown={e => {
            const next =
              e.key === (vertical ? "ArrowDown" : "ArrowRight")
                ? i + 1
                : e.key === (vertical ? "ArrowUp" : "ArrowLeft")
                  ? i - 1
                  : e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? items.length - 1
                      : undefined
            if (next === undefined) return
            e.preventDefault()
            const index = (next + items.length) % items.length
            choose(index)
            e.currentTarget.parentElement?.querySelectorAll("button")[index]?.focus()
          }}
        >
          <span>
            <EmojiText text={label} />
          </span>{" "}
          <small>{count.toLocaleString(lang)}</small>
        </button>
      ))}
    </div>
  )
}

function Glossary({ page }: { page: Readonly<Record<string, unknown>> & { id: string; title: string } }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const { openDialog } = useActions()
  const terms = useMemo(() => termsOf(page), [page])
  const banned = useMemo(() => bannedOf(page), [page])
  const groups = useMemo(() => termGroupsOf(terms), [terms])
  const [words, setWords] = useState(false)
  const [termQuery, setTermQuery] = useState("")
  const [wordQuery, setWordQuery] = useState("")
  // 改名しても同じ分類を開くため、元の名前が無くなったらその中の用語をたどる
  const [choice, setChoice] = useState<{ category: string; id: string } | undefined>()
  const active =
    groups.find(g => g.category === choice?.category) ?? groups.find(g => g.terms.some(r => r.id === choice?.id))
  const categories = groups
    .filter(g => g.category === NO_CATEGORY)
    .concat(groups.filter(g => g.category !== NO_CATEGORY))
  const items = [
    { id: "all", label: t("All"), count: terms.length },
    ...categories.map(g => ({
      id: `category:${g.category}`,
      label: g.category || t("No category"),
      count: g.terms.length,
    })),
  ]
  const selected = active ? categories.indexOf(active) + 1 : 0
  const choose = (index: number) => {
    const group = categories[index - 1]
    const first = group?.terms[0]
    setChoice(group && first ? { category: group.category, id: first.id } : undefined)
  }
  const showCategories = !words && groups.some(g => g.category !== NO_CATEGORY)
  const termWritable = useAllowedOn(
    TERM_SET.id,
    { term: PROBE_ARG, meaning: PROBE_ARG, category: PROBE_ARG },
    { page: page.id },
  ).ok
  const categoryIds = active?.terms.map(r => r.id) ?? [PROBE_ARG]
  const canRename = useAllowedOn(
    CATEGORY_RENAME.id,
    { category: active?.category || PROBE_ARG, name: PROBE_ARG, ids: categoryIds },
    { page: page.id },
  ).ok
  const bannedWritable = useAllowedOn(BANNED_SET.id, { banned: [] }, { page: page.id }).ok
  const writable = words ? bannedWritable : termWritable
  const edit = (id?: string) =>
    words
      ? openDialog(BANNED_DIALOG.id, { page: page.id, word: id ?? null })
      : openDialog(TERM_DIALOG.id, { page: page.id, term: id, category: active?.category ?? NO_CATEGORY })
  const query = words ? wordQuery : termQuery
  const needle = query.trim().toLocaleLowerCase(lang)
  const matches = (a: string, b: string) =>
    a.toLocaleLowerCase(lang).includes(needle) || b.toLocaleLowerCase(lang).includes(needle)
  const visible = words
    ? []
    : (active ? [active] : groups)
        .map(g => ({ ...g, terms: g.terms.filter(r => matches(r.term, r.meaning)) }))
        .filter(g => g.terms.length)
  const rows = words ? banned.filter(r => matches(r.word, r.instead)) : []
  const filter = t(words ? "Filter by word or alternative" : "Filter by term or meaning")
  return (
    <div className={styles.glossary}>
      <div className={styles.column}>
        <div className={styles.head}>
          <div className={styles.headLeft}>
            <h2 className={styles.title}>
              <EmojiText text={page.title} />
            </h2>
            <ToDecide />
          </div>
          <ExportButton page={page} />
        </div>
        <Tabs
          items={[
            { id: "terms", label: t("Terms"), count: terms.length },
            { id: "banned", label: t("Words not to use"), count: banned.length },
          ]}
          selected={words ? 1 : 0}
          choose={i => setWords(i === 1)}
        />
        <div className={styles.body}>
          {showCategories && <Tabs vertical items={items} selected={selected} choose={choose} />}
          <div className={styles.panel}>
            {showCategories && (
              <div className={styles.categoryBar}>
                <select
                  className={styles.picker}
                  aria-label={t("Category")}
                  value={selected}
                  onChange={e => choose(e.currentTarget.selectedIndex)}
                >
                  {items.map(({ id, label, count }, i) => (
                    <option key={id} value={i}>
                      {label}　{count.toLocaleString(lang)}
                    </option>
                  ))}
                </select>
                {active && (
                  <h3 className={styles.selected}>
                    <EmojiText text={active.category || t("No category")} />　{active.terms.length.toLocaleString(lang)}
                  </h3>
                )}
                {active?.category && canRename ? (
                  <button
                    type="button"
                    onClick={() =>
                      openDialog(RENAME_DIALOG.id, {
                        page: page.id,
                        category: active.category,
                        ids: categoryIds,
                      })
                    }
                  >
                    {t("Rename category")}
                  </button>
                ) : null}
              </div>
            )}
            <div className={styles.tools}>
              <TextField
                type="search"
                aria-label={filter}
                placeholder={filter}
                value={query}
                onChange={e => (words ? setWordQuery : setTermQuery)(e.currentTarget.value)}
              />
              {words && writable && (
                <button type="button" onClick={() => openDialog(BANNED_DIALOG.id, { page: page.id })}>
                  {t("Edit all ({count})", { count: banned.length.toLocaleString(lang) })}
                </button>
              )}
              {writable && (
                <button type="button" className={styles.primary} onClick={() => edit()}>
                  ＋ {t(words ? "Add a word" : "Add a term")}
                </button>
              )}
            </div>
            <div className={styles.results} key={JSON.stringify([words, active?.category, needle])}>
              {!rows.length && !visible.length && (
                <p className={styles.empty}>{t(needle ? "No matches" : words ? "None" : "No terms yet")}</p>
              )}
              {rows.length > 0 && <Rows words rows={rows} edit={writable ? edit : undefined} />}
              {visible.map(g => (
                <section key={g.category} className={styles.group}>
                  {showCategories && !active && (
                    <h3 className={styles.category}>
                      <EmojiText text={g.category || t("No category")} />
                    </h3>
                  )}
                  <Rows rows={g.terms} edit={writable ? edit : undefined} />
                </section>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Rows({
  words,
  rows,
  edit,
}: {
  words?: boolean
  rows: readonly (Term | Banned)[]
  edit: ((id: string) => void) | undefined
}) {
  const t = useMessages(kit)
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th className={styles.term}>{t(words ? "Words not to use" : "Term")}</th>
          <th>{t(words ? "Alternative" : "Meaning")}</th>
          {edit && <th className={styles.edit} />}
        </tr>
      </thead>
      <tbody>
        {rows.map(row => (
          <tr key={row.id}>
            <td className={styles.term}>
              <EmojiText text={"term" in row ? row.term : row.word} />
            </td>
            <td className={styles.meaning}>
              {"meaning" in row ? <MeaningText text={row.meaning} /> : <EmojiText text={row.instead || "—"} />}
            </td>
            {edit && (
              <td className={styles.edit}>
                <button type="button" aria-label={t(words ? "Edit word" : "Edit term")} onClick={() => edit(row.id)}>
                  {t("Edit")}
                </button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
const NO_SHOWN_PROJECT = "-"

// 見ているプロジェクト情報のブックのプロジェクト（ほかのブックでは NO_SHOWN_PROJECT）
function useShownProject(): string {
  const book = useShownBook()
  const entry = useBackyardEntry(book)
  return book !== NO_BOOK && entry !== NO_BACKYARD_ENTRY && entry.workKey.subject === PROJECT_SUBJECT
    ? entry.workKey.id
    : NO_SHOWN_PROJECT
}

// 題の隣の「確認待ち N →」: 押すとスクリーン「用語提案」を開く。確認待ちの語が無ければ出さない（ビジターの窓には提案が届かないので出ない）
function ToDecide() {
  const t = useMessages(kit)
  const project = useShownProject()
  const openProposals = useOpenProposals()
  const count = useWaitingCount(project)
  if (count === 0) return null
  return (
    <button type="button" className={styles.toDecide} onClick={() => openProposals(project)}>
      {t("To decide {count}", { count })} →
    </button>
  )
}

// 題の行の右の［エクスポート］: 見ている用語集を md にしてダウンロードする
function ExportButton({ page }: { page: Readonly<Record<string, unknown>> }) {
  const t = useMessages(kit)
  const exportGlossary = useExportGlossary(useShownProject(), page)
  return <BarButton onClick={exportGlossary}>{t("Export")}</BarButton>
}
