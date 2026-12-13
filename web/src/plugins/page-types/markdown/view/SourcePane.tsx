// ソースのペインの中身: ページの原文を書くテキストForm。書くたびに、変わった所を page-update の find・replace（source-edit.ts）で送る。
// 続けて書いた物は 1 つの画面の履歴の段にまとめる（いつ切るかは source-edit.ts。日本語の変換中は、書く所の動きを見ない）。
// ほかから原文が変わったら（AI・元に戻す・送れなかったなど）、書いている物をページの原文にし、書く所をずらして保つ。日本語の変換中は送らず、変換が終わってから送る・合わせる。
// 書いている間（テキストFormにフォーカスがある間）は、そのページに編集ロックを掛ける。行えなければ（ロック中など）書けない。Tab キーは利用者の設定の項目（tab-key.ts）の字を書く。元に戻す・やり直すのキーは、このテキストFormが名乗るキーの範囲で base のコマンドに渡し、テキストForm自身の元に戻すは使わない。
// テキストFormは、同じ原文を同じ字の並びで写した物（行ごとに分け、行の中をブロックごとに切った、見えない写し）に重ね、写しの高さで伸ばす（ペインがスクロールする。ブロックの上端は写しで測る）。
// 利用者の設定で、写しの上に印を描く（字は足さない）: 左の列の行番号、カーソルのある行の下線（折り返した行は最後の見た目の行の下）、空白（半角・全角・Tab）の印。
// base の検索ダイアログを開いている間は、写しの字の上で当たりを光らせ（今の当たりは濃く、見えるようにスクロールする）、閉じたら今の当たりをテキストFormで選ぶ
import {
  type ChangeEvent,
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useActions, useAllowed, usePerform, useUserSetting } from "../../../../plugin-api/ui"
import type { MarkdownDocument } from "../../../base"
import {
  NO_CARET,
  NO_SPAN,
  SEARCH_CURRENT_HIGHLIGHT,
  SEARCH_HIGHLIGHT,
  TextArea,
  useAnchorTextRef,
  useEditLock,
  useHighlightRanges,
  useSearchHits,
  useSearchPick,
} from "../../../base/ui"
import { SOURCE_KEY_SCOPE } from "../markdown"
import { blankRuns, sourceLines } from "../scroll-sync"
import { caretMoved, followCaret, PAUSED, planWrite, type Writing, wrote } from "../source-edit"
import { CURRENT_LINE, LINE_NUMBERS, SHOW_WHITESPACE } from "../source-look"
import { TAB_KEY, tabKeyText } from "../tab-key"
import styles from "./MarkdownView.module.css"
import { mirrorRanges, scrollToRange } from "./search-ranges"

const NO_LOCK: readonly string[] = []

type Props = {
  outermost: string // ステージで開いているステージエントリの id（画面の履歴の段を続ける先）
  page: string
  text: string // ページの原文
  document: MarkdownDocument // ページの原文を読んだ物（書いている物より古いことがある。ブロックの始まりの位置だけを使う）
  scrollRef: RefObject<HTMLDivElement | null>
  onScroll: () => void
}

export function SourcePane({ outermost, page, text, document, scrollRef, onScroll }: Props) {
  const perform = usePerform()
  const { continueStep } = useActions()
  const allowed = useAllowed("@matomezu/base:page-update", { page })
  const tab = tabKeyText(useUserSetting(TAB_KEY.id))
  const numbered = useUserSetting(LINE_NUMBERS.id) === true
  const underlined = useUserSetting(CURRENT_LINE.id) === true
  const blanks = useUserSetting(SHOW_WHITESPACE.id) === true
  const [caretLine, setCaretLine] = useState<number | null>(null) // 書く所のある行の番号（テキストFormにフォーカスがある間）
  const [caretAt, setCaretAt] = useState<number | typeof NO_CARET>(NO_CARET) // 書く所（テキストFormにフォーカスがある間）
  // 書いている間（テキストFormにフォーカスがある間）は、そのページに編集ロックを掛ける（開いているだけでは掛けない）
  useEditLock(page, caretLine === null ? NO_LOCK : [page])
  const [draft, setDraft] = useState(text)
  const field = useRef<HTMLTextAreaElement>(null)
  const base = useRef(text) // 書いている物の元にした、ページの原文
  const latest = useRef(text) // いちばん新しいページの原文
  const composing = useRef(false)
  const writing = useRef<Writing>(PAUSED)
  const caret = useRef<number | null>(null) // 次に描いたあとに置く書く所
  const mirror = useRef<HTMLPreElement>(null)

  // 検索の当たりを写しの上で光らせ、今の当たりが変わったら見えるようにスクロールする
  const search = useSearchHits(page)
  const [lit, setLit] = useState<{ all: Range[]; current: Range[] }>({ all: [], current: [] })
  // biome-ignore lint/correctness/useExhaustiveDependencies: 写しは書いている物 draft で描き直すので、そのたびに Range を作り直す
  useLayoutEffect(() => {
    const current = search.current === "none" ? [] : mirrorRanges(mirror.current, [search.current])
    setLit({ all: mirrorRanges(mirror.current, search.hits), current })
  }, [search, draft])
  // 写しを、原文の text の字のアンカーにする（書いている物 draft の字。付いた字を塗り、ほかのペインが無ければ乗せている間か書く所が字の中にある間だけ鳥とスタンドを立てる）
  const textAnchor = useMemo(
    () => ({
      text: draft,
      stands: "hover" as const,
      caret: caretAt,
      rangesOf: (span: { start: number; end: number }) => mirrorRanges(mirror.current, [span]),
      spanOf: () => NO_SPAN,
    }),
    [draft, caretAt],
  )
  const anchorRef = useAnchorTextRef("text", textAnchor)
  useHighlightRanges(SEARCH_HIGHLIGHT, lit.all)
  useHighlightRanges(SEARCH_CURRENT_HIGHLIGHT, lit.current)
  const currentAt = search.current === "none" ? "none" : `${search.current.start}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: 今の当たりが替わったときだけスクロールする（光らせ直しでは動かさない）
  useEffect(() => scrollToRange(scrollRef.current, lit.current[0]), [currentAt, lit.current.length > 0])
  // 検索ダイアログを閉じたら、今の当たりを選んで書けるようにする
  useSearchPick(page, hit => {
    const el = field.current
    if (!el) return
    el.focus()
    el.setSelectionRange(hit.start, hit.end)
  })

  // ほかから変わったページの原文に合わせる（書いている物に、送っていない所は無い）
  const follow = () => {
    const now = latest.current
    if (now === base.current) return
    const el = field.current
    writing.current = PAUSED
    caret.current = el ? followCaret(base.current, now, el.selectionStart) : null
    base.current = now
    setDraft(now)
  }
  useLayoutEffect(() => {
    latest.current = text
    if (!composing.current) follow()
  })
  useLayoutEffect(() => {
    const el = field.current
    if (el && caret.current !== null) {
      el.setSelectionRange(caret.current, caret.current)
      caret.current = null
    }
  })

  // 書いた物 next を送り、送ろうとしたか返す（送ったあとにページの原文に合わせるのは、描き直したとき）
  const send = (next: string): boolean => {
    const el = field.current
    const now = Date.now()
    const plan = planWrite(base.current, next, latest.current, writing.current, now)
    if (plan.kind === "same") return false
    if (plan.kind === "send" && plan.continues) continueStep(outermost)
    const was = base.current
    base.current = next
    const done = plan.kind === "send" ? perform("@matomezu/base:page-update", { fields: plan.fields }, { page }) : null
    if (!done?.ok) {
      // 送れなければ、ページの原文に戻す（書いた字は残らない）
      base.current = was
      writing.current = PAUSED
      caret.current = el ? followCaret(next, was, el.selectionStart) : null
      setDraft(was)
      return true
    }
    writing.current = wrote(now, el?.selectionStart ?? 0)
    return true
  }

  const onChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(e.target.value)
    if (!composing.current) send(e.target.value)
  }
  // 書く所を動かしたら、次は別の画面の履歴の段（変換中は、変換の字で書く所が動くので見ない）
  const onSelect = () => {
    const el = field.current
    if (el && !composing.current) writing.current = caretMoved(writing.current, el.selectionStart, el.selectionEnd)
    if (el) setCaretLine(lineAt(el.value, el.selectionStart))
    if (el) setCaretAt(el.selectionStart)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return
    const el = e.currentTarget
    if (el.readOnly) return
    e.preventDefault()
    el.setRangeText(tab, el.selectionStart, el.selectionEnd, "end")
    setDraft(el.value)
    send(el.value)
  }
  // テキストForm自身の元に戻す・やり直す（ブラウザのメニューなど）は使わない
  useEffect(() => {
    const el = field.current
    const stop = (e: InputEvent) => {
      if (e.inputType === "historyUndo" || e.inputType === "historyRedo") e.preventDefault()
    }
    el?.addEventListener("beforeinput", stop)
    return () => el?.removeEventListener("beforeinput", stop)
  }, [])

  const lines = useMemo(
    () =>
      sourceLines(
        draft,
        document.blocks.map(b => b.range.start),
      ),
    [draft, document],
  )
  const look = { "--source-gutter": numbered ? `${String(lines.length).length + 2}ch` : "0px" } as CSSProperties
  const shown = (text: string) =>
    blanks
      ? blankRuns(text).map((r, i) =>
          r.blank ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: 字の並びの中の位置で区別する
            <span key={i} className={styles.blank} data-blank={r.blank}>
              {r.text}
            </span>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: 字の並びの中の位置で区別する
            <Fragment key={i}>{r.text}</Fragment>
          ),
        )
      : text
  return (
    <div ref={scrollRef} className={styles.scroll} onScroll={onScroll}>
      <div className={styles.sourceBox} style={look} data-line-numbers={numbered}>
        <pre
          ref={el => {
            mirror.current = el
            anchorRef(el)
          }}
          className={`${styles.source} ${styles.sourceCopy}`}
          aria-hidden
        >
          {lines.map(line => (
            <div
              // 行の番号で区別する（前で字を書いても、後ろの行を作り直さない）
              key={line.n}
              className={styles.line}
              data-line={line.n}
              data-line-start={line.start}
              data-current={underlined && line.n === caretLine ? true : undefined}
            >
              {line.pieces.map((p, i) =>
                p.block ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 行の中の何番目かで区別する（原文の中の位置は前で字を書くとずれる）
                  <span key={i} data-markdown-block={p.start}>
                    {shown(p.text)}
                  </span>
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 行の中の何番目かで区別する（原文の中の位置は前で字を書くとずれる）
                  <Fragment key={i}>{shown(p.text)}</Fragment>
                ),
              )}
              {/* 空の行も、テキストFormと同じ高さにする（幅の無い字） */}
              {line.pieces.every(p => p.text === "") && "\u200b"}
            </div>
          ))}
        </pre>
        <TextArea
          ref={field}
          className={`${styles.source} ${styles.sourceField}`}
          value={draft}
          readOnly={!allowed.ok}
          spellCheck={false}
          data-key-scope={SOURCE_KEY_SCOPE.id}
          onChange={onChange}
          onSelect={onSelect}
          onKeyDown={onKeyDown}
          onFocus={e => {
            setCaretLine(lineAt(e.currentTarget.value, e.currentTarget.selectionStart))
            setCaretAt(e.currentTarget.selectionStart)
          }}
          onBlur={() => {
            writing.current = PAUSED
            setCaretLine(null)
            setCaretAt(NO_CARET)
          }}
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionEnd={e => {
            composing.current = false
            // 送らなければ、変換中に変わったページの原文に合わせる
            if (!send(e.currentTarget.value)) follow()
          }}
        />
      </div>
    </div>
  )
}

// 原文 text の位置 at がある行の番号（1 から）
const lineAt = (text: string, at: number): number => text.slice(0, at).split("\n").length
