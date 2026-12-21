// 印刷プレビューの右サイドパネルの、印刷範囲のチェック: ステージエントリの並び（バインダ・ページ・参照エントリ）をチェックで選ぶ。
// バインダはまとめて選び、開けばその中のページを 1 枚ずつ選べる（一部だけ選んだバインダは、初めから開いておく）。「全部を選ぶ」でステージエントリの全部に戻す。
// 選べる物が 1 つしか無い物（ブックの外のページ 1 枚・ページ 1 枚だけのバインダなど）には出さない。印刷範囲は残さない（ステージの印刷プレビューが持つ）
import { useState } from "react"
import type { LineupEntry } from "../../../core/schema/book"
import { printRangeOf, WHOLE_RANGE } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { useStageHere } from "../../../ui/scope"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { useEntryLook } from "../page-tabs/lineup-entry"
import { OneLineText } from "../text/OneLineText"
import styles from "./PrintRangeField.module.css"
import type { PreviewedEntry } from "./previewed"
import { checkOf, hasRangeChoice, type RangeCheck, toggled } from "./print-range"

export function PrintRangeField({ whole }: { whole: PreviewedEntry }) {
  const t = useMessages(kit)
  const { setPrintRange } = useActions()
  const range = useStageHere(printRangeOf)
  const lineup = whole.lineup
  if (!hasRangeChoice(lineup)) return null
  const change = (entry: string, on: boolean) => setPrintRange(toggled(lineup, range, entry, on))
  return (
    <fieldset className={styles.field}>
      <legend className={styles.title}>{t("Print range")}</legend>
      <button
        type="button"
        className={styles.all}
        disabled={range === WHOLE_RANGE}
        onClick={() => setPrintRange(WHOLE_RANGE)}
      >
        {t("Select all")}
      </button>
      <ul className={styles.rows}>
        {lineup.map(e => (
          <EntryRow key={e.id} entry={e} check={id => checkOf(lineup, range, id)} onChange={change} />
        ))}
      </ul>
    </fieldset>
  )
}

function EntryRow({
  entry,
  check,
  onChange,
}: {
  entry: LineupEntry
  check: (id: string) => RangeCheck
  onChange: (entry: string, on: boolean) => void
}) {
  const now = check(entry.id)
  const [open, setOpen] = useState(now === "some")
  const pages = entry.kind === "binder" ? entry.lineup : []
  const look = useEntryLook()(entry)
  return (
    <li>
      <div className={styles.row}>
        {pages.length > 0 ? (
          <button
            type="button"
            className={styles.fold}
            aria-expanded={open}
            aria-label={look.title}
            onClick={() => setOpen(!open)}
          >
            {open ? "▾" : "▸"}
          </button>
        ) : (
          <span className={styles.fold} />
        )}
        <Check entry={entry} now={now} onChange={onChange} />
      </div>
      {open && (
        <ul className={styles.pages}>
          {pages.map(p => (
            <li key={p.id} className={styles.row}>
              <Check entry={p} now={check(p.id)} onChange={onChange} />
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

function Check({
  entry,
  now,
  onChange,
}: {
  entry: LineupEntry
  now: RangeCheck
  onChange: (entry: string, on: boolean) => void
}) {
  const look = useEntryLook()(entry)
  return (
    <label className={styles.check}>
      <input
        type="checkbox"
        checked={now === "on"}
        ref={el => {
          if (el) el.indeterminate = now === "some"
        }}
        onChange={ev => onChange(entry.id, ev.target.checked)}
      />
      <span className={styles.icon}>{look.icon}</span>
      <OneLineText text={look.title} />
    </label>
  )
}
