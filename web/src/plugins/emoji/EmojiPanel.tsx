// 絵文字パネル（入力補助パネル）: 探す入力Form・肌色・種類のタブ・一覧（最近使った物と種類ごと）・指した物の名前。選ぶと字を挿して閉じ、入力Form に戻る。
// 開いたら探す入力Formに焦点。探す入力Formの ↓ で一覧へ、一覧は ↑↓←→ でマスを動かし Enter で挿す（一番上の行の ↑ で探す入力Formへ）。Tab はふつうに焦点を送る
import { type CSSProperties, type KeyboardEvent, type RefObject, useEffect, useMemo, useRef, useState } from "react"
import { useMessages, useSettings } from "../../plugin-api/ui"
import { EmojiText, NO_PLUGIN_FILE, NOT_LOADED, type TextAssistPanelProps, TextField } from "../base/ui"
import styles from "./EmojiPanel.module.css"
import { type At, type Cell, COLUMNS, movedAt, NO_EMOJI, panelSections, type Section, TABS, TO_SEARCH } from "./grid"
import { kit } from "./kit"
import { SKIN_TONE_TITLES, SKIN_TONE_VALUES } from "./settings"
import { type EmojiTable, nameIn, withSkinTone } from "./table"
import { useEmojiTable, useRecent, useSkinTone } from "./use-emoji"

export function EmojiPanel(props: TextAssistPanelProps) {
  const t = useMessages(kit)
  const table = useEmojiTable()
  if (table === NOT_LOADED || table === NO_PLUGIN_FILE)
    return (
      <div className={styles.panel} style={COLUMNS_STYLE}>
        <p className={styles.note}>{t(table === NOT_LOADED ? "Loading emoji" : "Cannot read emoji")}</p>
      </div>
    )
  return <EmojiPanelView {...props} table={table} />
}

// 一覧の列の数（grid.ts の COLUMNS）を CSS に渡す
const COLUMNS_STYLE = { "--columns": COLUMNS } as CSSProperties
// 名前を出しているマスが無い
const NO_POINTED: unique symbol = Symbol("no pointed")

const ARROWS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"])
const atKey = (a: At) => `${a.section}-${a.index}`
// 肌色を選ぶ見本の字
const SKIN_SAMPLE = "✋"

function EmojiPanelView({ target, close, table }: TextAssistPanelProps & { table: EmojiTable }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const { recent, add } = useRecent()
  const skin = useSkinTone()
  const [search, setSearch] = useState("")
  const [at, setAt] = useState<At>({ section: 0, index: 0 })
  const [pointed, setPointed] = useState<Cell | typeof NO_POINTED>(NO_POINTED)
  const [skinOpen, setSkinOpen] = useState(false)
  const sections = useMemo(() => panelSections(table, recent, search, skin.tone), [table, recent, search, skin.tone])
  const list = useRef<HTMLDivElement>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const skinButton = useRef<HTMLButtonElement>(null)
  // 肌色の行を閉じ、焦点を肌色のボタンへ戻す（行の中の焦点が消えて Esc がパネルに届かなくならないように）
  const closeSkin = () => {
    setSkinOpen(false)
    skinButton.current?.focus()
  }
  useEffect(() => searchField.current?.focus(), [])

  const pick = (cell: Cell) => {
    target.insert(cell.char)
    add(cell.char)
    close()
  }
  const focusAt = (a: At) => {
    setAt(a)
    list.current?.querySelector<HTMLElement>(`[data-at="${atKey(a)}"]`)?.focus()
  }
  const onSearchKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" || sections.length === 0) return
    e.preventDefault()
    focusAt({ section: 0, index: 0 })
  }
  const onCellKey = (e: KeyboardEvent) => {
    if (!ARROWS.has(e.key)) return
    e.preventDefault()
    const next = movedAt(sections, at, e.key as Parameters<typeof movedAt>[2])
    if (next === TO_SEARCH) searchField.current?.focus()
    else focusAt(next)
  }
  const sample = table.byChar.get(SKIN_SAMPLE)

  return (
    <div className={styles.panel} style={COLUMNS_STYLE}>
      <div className={styles.head}>
        <TextField
          ref={searchField}
          type="search"
          assists={false}
          className={styles.search}
          placeholder={t("Search")}
          aria-label={t("Search")}
          value={search}
          onChange={e => {
            setSearch(e.target.value)
            setAt({ section: 0, index: 0 })
          }}
          onKeyDown={onSearchKey}
        />
        {sample ? (
          <button
            ref={skinButton}
            type="button"
            className={styles.skin}
            title={t("Skin tone")}
            aria-label={t("Skin tone")}
            aria-expanded={skinOpen}
            disabled={!skin.canChange}
            onClick={() => setSkinOpen(!skinOpen)}
          >
            <EmojiText text={withSkinTone(sample, skin.tone)} />▾
          </button>
        ) : null}
      </div>
      {skinOpen && sample && skin.canChange ? (
        <fieldset
          className={styles.tones}
          aria-label={t("Skin tone")}
          onKeyDown={e => {
            if (e.key !== "Escape") return
            e.preventDefault()
            e.stopPropagation()
            closeSkin()
          }}
        >
          {SKIN_TONE_VALUES.map((value, tone) => (
            <button
              key={value}
              type="button"
              aria-label={t(SKIN_TONE_TITLES[value])}
              aria-pressed={tone === skin.tone}
              className={styles.cell}
              onClick={() => {
                skin.set(tone)
                closeSkin()
              }}
            >
              <EmojiText text={withSkinTone(sample, tone)} />
            </button>
          ))}
        </fieldset>
      ) : null}
      <div className={styles.tabs}>
        {TABS.map(tab => (
          <button
            key={tab.section}
            type="button"
            className={styles.tab}
            title={t(tab.title)}
            aria-label={t(tab.title)}
            disabled={!sections.some(s => s.id === tab.section)}
            onClick={() =>
              list.current?.querySelector(`[data-section="${tab.section}"]`)?.scrollIntoView({ block: "start" })
            }
          >
            <EmojiText text={tab.icon} />
          </button>
        ))}
      </div>
      <div ref={list} className={styles.list}>
        {sections.length === 0 ? <p className={styles.note}>{t("No emoji found")}</p> : null}
        {sections.map((section, s) => (
          <SectionView
            key={section.id}
            section={section}
            sectionIndex={s}
            at={at}
            onPick={pick}
            onPoint={setPointed}
            onKeyDown={onCellKey}
            onFocusCell={index => setAt({ section: s, index })}
            list={list}
          />
        ))}
      </div>
      <div className={styles.foot} aria-live="polite">
        {pointed !== NO_POINTED ? (
          <>
            <span className={styles.footGlyph}>
              <EmojiText text={pointed.char} />
            </span>
            {pointed.emoji === NO_EMOJI ? null : (
              <>
                <span>{nameIn(pointed.emoji, lang)}</span>
                {pointed.emoji.names[0] === undefined ? null : (
                  <span className={styles.code}>:{pointed.emoji.names[0]}:</span>
                )}
              </>
            )}
          </>
        ) : null}
      </div>
    </div>
  )
}

// 節 el が一覧 list の見える所に近づいたか（一度近づいたらそのまま）。絵文字の絵は描くとすぐ読むので、近づくまでマスに絵を描かない
function useNear(el: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const target = el.current
    if (near || target === null) return
    const seen = new IntersectionObserver(entries => entries.some(e => e.isIntersecting) && setNear(true), {
      root: list.current,
      rootMargin: "200px 0px",
    })
    seen.observe(target)
    return () => seen.disconnect()
  }, [el, list, near])
  return near
}

// 一覧の節 1 つ: 見出しとマス。焦点を受けるのは位置 at のマスだけ（ほかのマスへは矢印のキーで動く）
function SectionView({
  section,
  sectionIndex,
  at,
  onPick,
  onPoint,
  onKeyDown,
  onFocusCell,
  list,
}: {
  section: Section
  sectionIndex: number
  at: At
  onPick: (cell: Cell) => void
  onPoint: (cell: Cell) => void
  onKeyDown: (e: KeyboardEvent) => void
  onFocusCell: (index: number) => void
  list: RefObject<HTMLElement | null>
}) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const el = useRef<HTMLElement>(null)
  const near = useNear(el, list)
  return (
    <section ref={el} className={styles.section} data-section={section.id} aria-label={t(section.title)}>
      <h3 className={styles.heading}>{t(section.title)}</h3>
      <div className={styles.grid}>
        {section.cells.map((cell, i) => (
          <button
            key={cell.char}
            type="button"
            className={styles.cell}
            data-at={atKey({ section: sectionIndex, index: i })}
            tabIndex={at.section === sectionIndex && at.index === i ? 0 : -1}
            aria-label={cell.emoji === NO_EMOJI ? cell.char : nameIn(cell.emoji, lang)}
            onClick={() => onPick(cell)}
            onPointerEnter={() => onPoint(cell)}
            onFocus={() => {
              onPoint(cell)
              onFocusCell(i)
            }}
            onKeyDown={onKeyDown}
          >
            {near ? <EmojiText text={cell.char} /> : null}
          </button>
        ))}
      </div>
    </section>
  )
}
