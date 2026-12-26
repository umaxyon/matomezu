// 検索ダイアログ（ウィジェット search-dialog。根のスロットに置く）: 検索を開いているステージ（カレントのステージを先に）の検索を、画面の上に浮かぶダイアログで見せる。
// ほかの操作を止めない（ページをスクロールしたり書いたりできる。外を押しても閉じない）。見出しを掴んで動かせ（Escape で取り消す）、動かした所は閉じても覚える。
// 探す字・置き換える字・切り替え（大文字小文字・正規表現・範囲・端で回る）は base のプラグイン状態（state.ts）に書き、
// 変えたら今の当たりを選び直す（計算は search.ts）。次・前・置換・閉じるはコマンド（index.ts）。入力Formは検索のキーの範囲を名乗る

import { type PointerEvent, useEffect, useRef } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { Point } from "../../../core/geom"
import { NO_PAGE } from "../../../core/stage"
import { recentBookScreen } from "../../../core/window"
import { NO_BOOK } from "../../../store/commands/def"
import { pluginValueOf } from "../../../store/plugin-state"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { usePluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { StageScope } from "../../../ui/scope"
import { useMatomezuState } from "../../../ui/store-context"
import { useBook, useCoreCatalog, usePage, useStage } from "../../../ui/view-hooks"
import { controlClass } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useRevealHere } from "../stand/reveal-request"
import { TextField } from "../text/TextField"
import { FLOATING_WINDOW } from "../utils/floating"
import { stagePageId } from "../utils/opened-page"
import { useOpenedPages } from "../utils/useOpenedPages"
import { NO_DRAG_EDGE, NOT_DRAGGING, type PointerDrag, usePointerDrag } from "../utils/usePointerDrag"
import {
  SEARCH_CLOSE,
  SEARCH_KEY_SCOPE,
  SEARCH_NEXT,
  SEARCH_PREVIOUS,
  SEARCH_REPLACE_ALL,
  SEARCH_REPLACE_ONE,
} from "./index"
import styles from "./SearchDialog.module.css"
import { changedSearch, ownerOfPiece, searchableOf, searchCount } from "./search"
import { SEARCH_AT_STATE, SEARCH_STATE, type SearchOpen } from "./state"
import { useReadSearchHere, useSearchHere } from "./useSearchHere"

// 開いたことの無いときの、窓の右上からの位置
const FIRST_AT = { right: 24, top: 64 }

// 左上を at に置く。窓の外へ出し切らない（見出しが窓の中に残る。窓を縮めている間も）
const placedAt = (at: Point) => ({
  left: `clamp(0px, ${at.x}px, 100vw - 80px)`,
  top: `clamp(0px, ${at.y}px, 100vh - 32px)`,
})

export function SearchDialogHost() {
  const stage = useMatomezuState(s => {
    const open = (id: string) => pluginValueOf(s.pluginValues, id, SEARCH_STATE) !== undefined
    const ws = recentBookScreen(s.window)?.stages
    if (!ws) return null
    if (open(ws.current)) return ws.current
    return ws.stages.find(st => open(st.id))?.id ?? null
  })
  // 中の物の描いている場所を、検索を開いたステージにする
  return stage ? (
    <StageScope stage={stage}>
      <SearchDialog key={stage} stage={stage} />
    </StageScope>
  ) : null
}

function SearchDialog({ stage }: { stage: string }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const book = useBook()
  const page = usePage()
  const within = useOpenedPages()
  const view = useStage()
  const opened = stagePageId(view)
  const search = useSearchHere()
  const at = usePluginState(kit, SEARCH_AT_STATE)
  const readSearch = useReadSearchHere()
  const setSearch = useSetPluginState(kit, SEARCH_STATE)
  const setAt = useSetPluginState(kit, SEARCH_AT_STATE)
  const next = useCommand(SEARCH_NEXT.id)
  const previous = useCommand(SEARCH_PREVIOUS.id)
  const close = useCommand(SEARCH_CLOSE.id)
  const replaceOne = useCommand(SEARCH_REPLACE_ONE.id)
  const replaceAll = useCommand(SEARCH_REPLACE_ALL.id)
  const find = useRef<HTMLInputElement>(null)
  const replace = useRef<HTMLInputElement>(null)
  // 見出しのドラッグ。途中の位置はここだけで持ち、離したときに、見えている所を覚える（Escape で取り消すと、覚えた所へ戻る）
  const box = useRef<HTMLDivElement>(null)
  const { drag, handlers } = usePointerDrag<"head">(() => {
    const r = box.current?.getBoundingClientRect()
    if (r) setAt({ x: r.left, y: r.top })
  }, NO_DRAG_EDGE)
  // ドラッグの間の、ダイアログの左上（掴んだ所は見出しの左上から測ってあるので、ダイアログの枠の太さを引く）
  const dragged = (d: PointerDrag<"head">): Point => ({
    x: d.x - d.grab.x - (box.current?.clientLeft ?? 0),
    y: d.y - d.grab.y - (box.current?.clientTop ?? 0),
  })
  const shownAt = drag === NOT_DRAGGING ? at : dragged(drag)
  // 開くたびに、開き方の入力Formに焦点を当てて中の字を選ぶ（打つ・切り替えるたびには当てない）
  const openedN = search === NO_STATE ? undefined : search.opened
  const focus = search === NO_STATE ? undefined : search.focus
  useEffect(() => {
    if (openedN === undefined) return
    const el = focus === "replace" ? replace.current : find.current
    el?.focus()
    el?.select()
  }, [openedN, focus])
  // 当たりを物ごとに光らせるページ（byOwner）なら、今の当たりが替わるたびに、その物を見える所へ寄せる（ほかのページなら、開いて描かれてから）
  const reveal = useRevealHere()
  const cur = search === NO_STATE ? "none" : search.current
  const revealed = (() => {
    if (cur === "none") return "none"
    const searchable = searchableOf(
      catalog,
      within.find(p => p.id === cur.page),
    )
    return searchable !== "none" && searchable.byOwner ? ownerOfPiece(cur.piece) : "none"
  })()
  const currentAt = cur === "none" ? "none" : `${cur.page}:${cur.piece}:${cur.start}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: 今の当たりが替わったときだけ寄せる（描き直しでは動かさない）
  useEffect(() => {
    if (revealed !== "none") reveal([revealed])
  }, [currentAt])
  if (page === NO_PAGE) return null
  const s = searchableOf(catalog, page)
  if (search === NO_STATE || s === "none") return null
  // 探せるページの全部: 開いている物のページの全部
  const counted = searchCount(catalog, within, search, opened)
  const bad = counted.kind === "bad-pattern"
  const count =
    counted.kind === "bad-pattern"
      ? t("{at}/{all}", { at: 0, all: 0 })
      : counted.pages === "none" || counted.pages.at === 0
        ? t("{at}/{all}", { at: counted.at, all: counted.all })
        : t("{at}/{all} (page {page} of {pages})", {
            at: counted.at,
            all: counted.all,
            page: counted.pages.at,
            pages: counted.pages.all,
          })
  const none = counted.kind === "bad-pattern" || counted.all === 0

  // 検索を change で変える（探す字か切り替えが変われば、今の当たりを選び直す。search.ts の changedSearch）
  const update = (change: Partial<SearchOpen>) => {
    const was = readSearch()
    if (was !== NO_STATE) setSearch(changedSearch(catalog, within, was, change, opened))
  }
  const query = (change: Partial<SearchOpen["query"]>) => update({ query: { ...search.query, ...change } })

  return (
    <div
      ref={box}
      {...FLOATING_WINDOW}
      role="dialog"
      aria-label={t("Search dialog")}
      tabIndex={-1} // 見出しなど、焦点を持たない所を押しても焦点を中に残す（Escape で閉じられる）
      className={styles.dialog}
      data-key-scope={SEARCH_KEY_SCOPE.id}
      style={shownAt !== NO_STATE ? placedAt(shownAt) : FIRST_AT}
    >
      <Head title={t("Search")} closeLabel={t("Close search")} onClose={() => close.run()} grab={handlers("head")} />
      <div className={styles.row}>
        <label className={styles.label} htmlFor={`${stage}-search-find`}>
          {t("Find")}
        </label>
        <TextField
          id={`${stage}-search-find`}
          ref={find}
          className={`${controlClass} ${styles.input}`}
          value={search.query.text}
          aria-invalid={bad}
          data-key-scope={SEARCH_KEY_SCOPE.id}
          onChange={e => query({ text: e.target.value })}
        />
        <span className={styles.count} data-search-count>
          {count}
        </span>
      </div>
      <div className={styles.row}>
        <label className={styles.label} htmlFor={`${stage}-search-replace`}>
          {t("Replace with")}
        </label>
        <TextField
          id={`${stage}-search-replace`}
          ref={replace}
          className={`${controlClass} ${styles.input}`}
          value={search.replacement}
          data-key-scope={SEARCH_KEY_SCOPE.id}
          onChange={e => update({ replacement: e.target.value })}
        />
      </div>
      <div className={styles.buttons}>
        <button type="button" className={styles.button} disabled={!previous.enabled} onClick={() => previous.run()}>
          ↑ {t("Previous hit")}
        </button>
        <button type="button" className={styles.button} disabled={!next.enabled} onClick={() => next.run()}>
          ↓ {t("Next hit")}
        </button>
        <span className={styles.spacer} />
        <button
          type="button"
          className={styles.button}
          disabled={!replaceOne.enabled || none}
          onClick={() => replaceOne.run()}
        >
          {t("Replace one")}
        </button>
        <button
          type="button"
          className={styles.button}
          disabled={!replaceAll.enabled || none}
          onClick={() => replaceAll.run()}
        >
          {t("Replace all")}
        </button>
      </div>
      <div className={styles.row}>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={search.query.caseSensitive}
            onChange={e => query({ caseSensitive: e.target.checked })}
          />
          {t("Match case")}
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={search.query.regex} onChange={e => query({ regex: e.target.checked })} />
          {t("Regular expression")}
        </label>
      </div>
      <div className={styles.row} role="radiogroup" aria-label={t("Scope")}>
        <span className={styles.label}>{t("Scope")}</span>
        {(book !== NO_BOOK ? (["page", "book"] as const) : (["page"] as const)).map(scope => (
          <label key={scope} className={styles.check}>
            <input
              type="radio"
              name={`${stage}-search-scope`}
              checked={search.scope === scope}
              onChange={() => update({ scope })}
            />
            {t(scope === "page" ? "This page" : "Whole book")}
          </label>
        ))}
      </div>
      <label className={styles.check}>
        <input type="checkbox" checked={search.wrap} onChange={e => update({ wrap: e.target.checked })} />
        {t("Wrap around")}
      </label>
    </div>
  )
}

// 見出しの行: 掴む所（grab は usePointerDrag の handlers）。閉じるボタンの上では掴まない
function Head({
  title,
  closeLabel,
  onClose,
  grab,
}: {
  title: string
  closeLabel: string
  onClose: () => void
  grab: ReturnType<ReturnType<typeof usePointerDrag>["handlers"]>
}) {
  return (
    <div
      className={styles.head}
      {...grab}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        if (!(e.target as Element).closest("button")) grab.onPointerDown(e)
      }}
    >
      <span>{title}</span>
      <button type="button" className={styles.close} aria-label={closeLabel} title={closeLabel} onClick={onClose}>
        ×
      </button>
    </div>
  )
}
