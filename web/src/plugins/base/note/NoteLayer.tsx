// 伝言のレイヤー（ウィジェット note-layer）: 開いているブックの伝言を、付けた物の最後の 1 つのそばにスタンドで出す。
// 吹き出しを出す伝言は物の右に、文の始め（BUBBLE_CHARS 字）だけの吹き出しを、物の方へ曲がる尾を付けて出し、たたんだ伝言は物の右上の角に伝言の絵を出す。
// 吹き出しは右に入らなくても左に回さず、物に重ねもしない。いつもの位置（尾の先が物の右の端）のまま、置ける範囲の右の端に押されて幅を縮める。
// BUBBLE_MIN_W まで縮めても入らなければ、物が見える所の外に出たのと同じに、縁のマークポインタにする。
// ステージの外（物をずらして見せられないスクリーン）では、縮めもマークポインタにもせず、幅のまま左へ寄せて物に重ねる。
// AI が読んだ伝言は、吹き出しも絵も出さず、物の右上の角に緑の丸のチェックを出す（吹き出しを出すかのデータは変えない）。
// 角の絵とチェックは、角に出すほかの物（マークなど）と一緒に角のスタンドにまとまる（corner-status/corner.tsx。2 つ以上なら、乗せると広がる吹き出しから 1 つずつ選ぶ）。
// 角の中の並びは、マークの後に、たたんだ伝言、既読の伝言の順で、それぞれ付けた時点の新しい順。
// 付けた物の上の辺が見える所の外に出たら、吹き出しか絵かチェックの代わりにマークポインタを縁に出し、押すと付けた物を見せる（読まれていない伝言は丸の中に伝言の絵、読まれた伝言は緑の丸のチェック）。
// 吹き出しか絵かチェックを押すと、そばの、AI に伝えるスタンド（NoteStand）にその伝言を出す（吹き出しを出すかのデータは変えない）。
// 吹き出しにマウスかペンを乗せると、上に「隠す [はい]」を出し、はいでたたむ。角のたたんだ伝言の絵に乗せると「表示 [はい]　消す [はい]」を出し、
// 表示で吹き出しに戻し、消すで伝言を消す（タッチでは出さず、スタンドのボタンを使う。既読のチェックには出さない。変えられないときは出さない）。
// 吹き出しの色はスキンの bubble だけで、物や伝言の様子では変えない。AI に伝えるスタンドもこのレイヤーに出す。
// ページの伝言のほか、描いている所のアンカーが名指すレコードの伝言も、同じに出す
import { createContext, type MouseEvent, type ReactNode, useContext, useMemo } from "react"
import type { Anchor, Anchors, Annotation } from "../../../core/annotation"
import type { BookOn } from "../../../core/book-annotation"
import type { RecordOn } from "../../../core/record-annotation"
import { NO_PAGE } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { usePage } from "../../../ui/view-hooks"
import { AtCorner, useAtCornerBubble } from "../corner-status/corner"
import { kit } from "../kit"
import { useAnchorName } from "../label/anchor-name"
import { Ask, type AskItem } from "../stand/Ask"
import { useAnchoredBooks } from "../stand/anchor-context"
import { NOT_AWAY, StandAt, useStandAway, useStandFacing } from "../stand/anchors"
import { useAnnotatedRecordsHere } from "../stand/annotated-records"
import { StandPointer } from "../stand/StandPointer"
import { facingY } from "../stand/stand-place"
import { EmojiText } from "../text/EmojiText"
import { clampChars } from "../text/text"
import { lastAnchor } from "../utils/anchors"
import {
  useAnnotationAllowed,
  useAnnotationsOf,
  useBookAnnotationsOf,
  usePerformOrToast,
  useRecordAnnotationsOf,
} from "../utils/annotation-hooks"
import { NOTE_REMOVE, NOTE_UPDATE } from "./actions"
import { FOLDED_NOTE_STATUS_ID, READ_NOTE_STATUS_ID } from "./ids"
import styles from "./NoteLayer.module.css"
import { NoteStand } from "./NoteStand"
import { NOTE, type NoteProps } from "./note"
import { RecipientFace } from "./Recipient"
import { NOTE_OPEN } from "./tell"

const BUBBLE_CHARS = 20 // 吹き出しに出す、文の始めの字数
const POINTER = 24 // マークポインタの丸の大きさ（マークと同じ）
const BUBBLE_W = 180 // 吹き出しの幅と、範囲の右の端で止めたときに縮める下限
const BUBBLE_MIN_W = 72
const BUBBLE_FACE = 16 // 吹き出しの頭の鳥の顔の大きさ
const TAIL_W = 14 // 吹き出しの尾の幅と高さ（尾の先は左下。吹き出しの左の、物とのすき間に出す）
const TAIL_H = 16

export function NoteLayer() {
  const notes = useAnnotationsOf(NOTE.id)
  const records = useAnnotatedRecordsHere(NOTE.id)
  const books = useAnchoredBooks()
  return (
    <>
      <NoteStand />
      <Notes notes={notes} />
      {records.map(r => (
        <RecordNotes key={`${r.subject}\n${r.id}`} on={{ subject: r.subject, record: r.id }} />
      ))}
      {books.map(book => (
        <BookNotes key={book} book={book} />
      ))}
    </>
  )
}

// 伝言の宛先: 描いているページ（DRAWN_PAGE）か、レコードか、ブック（ブックの外のバインダも）
const DRAWN_PAGE = "drawn-page"
const NoteToContext = createContext<RecordOn | BookOn | typeof DRAWN_PAGE>(DRAWN_PAGE)

// レコード on の伝言（そのレコードを名指したアンカーのそばに出す）
function RecordNotes({ on }: { on: RecordOn }) {
  const notes = useRecordAnnotationsOf(on.subject, on.record, NOTE.id)
  return (
    <NoteToContext.Provider value={on}>
      <Notes notes={notes} />
    </NoteToContext.Provider>
  )
}

// ブックかブックの外のバインダ book の伝言（それを名指したアンカーのそばに出す）
function BookNotes({ book }: { book: string }) {
  const notes = useBookAnnotationsOf(book, NOTE.id)
  const on = useMemo(() => ({ book }), [book])
  return (
    <NoteToContext.Provider value={on}>
      <Notes notes={notes} />
    </NoteToContext.Provider>
  )
}

function Notes({ notes }: { notes: readonly Annotation[] }) {
  return notes.map(n => {
    const props = n.props as NoteProps
    const Shown = props.readAt !== undefined ? ReadNote : props.bubble ? BubbleStand : FoldedNote
    return <Shown key={n.id} id={n.id} anchors={n.anchors} props={props} />
  })
}

// 描いている伝言の宛先（描いているページなら、その id。ページを描いていなければ undefined）
function useNoteTo(): string | RecordOn | BookOn | undefined {
  const to = useContext(NoteToContext)
  const page = usePage()
  return to !== DRAWN_PAGE ? to : page === NO_PAGE ? undefined : page.id
}

// 伝言の吹き出し・絵・チェックを押したとき: そばの、AI に伝えるスタンドでその伝言を開く（コマンド note-open）。
// 物を押したときと同じく、焦点は押した物に残さない（Esc でスタンドを閉じられるように）
function useOpenNote(note: string) {
  const openNote = useCommand(NOTE_OPEN.id)
  const to = useNoteTo()
  return (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur()
    if (to === undefined) return
    openNote.run(typeof to === "object" ? { note, ...to } : { note, page: to })
  }
}

interface NoteViewProps {
  id: string
  anchors: Anchors
  props: NoteProps
}

// AI が読んだ伝言: 物の右上の角に、緑の丸のチェック。物が見える所の外にある間は、縁に緑の丸のチェックのマークポインタ
function ReadNote({ id, anchors, props }: NoteViewProps) {
  const t = useMessages(kit)
  const anchor = lastAnchor(anchors)
  const open = useOpenNote(id)
  return (
    <AtCorner
      anchor={anchor}
      status={READ_NOTE_STATUS_ID}
      at={props.addedAt}
      pointer={<ReadPointer anchor={anchor} center={{ x: POINTER / 2, y: POINTER / 2 }} />}
    >
      <CornerNoteButton
        className={styles.readCheck}
        label={t("Open note")}
        title={t("Read by AI: {text}", { text: clampChars(props.text, BUBBLE_CHARS) })}
        id={id}
        read
        onClick={open}
      >
        <ReadCheckIcon />
      </CornerNoteButton>
    </AtCorner>
  )
}

// 読まれていない伝言の、付けた物が見える所の外にある間のマークポインタ（丸の中に伝言の絵。center はスタンドの中の丸の真ん中）。
// 押すと付けた物を見せる。物が広く、見せても吹き出しが入らないときは、代わりに伝言を開く（onOpen）
function NotePointer({
  anchor,
  center,
  onOpen,
}: {
  anchor: Anchor
  center: { x: number; y: number }
  onOpen: (e: MouseEvent<HTMLButtonElement>) => void
}) {
  const t = useMessages(kit)
  const away = useStandAway()
  const opens = away !== NOT_AWAY && away.afterShow === "pointer"
  const show = t("Show {name}", { name: useAnchorName(anchor) })
  return (
    <StandPointer
      center={center}
      size={POINTER}
      label={opens ? t("Open note") : show}
      className={styles.pointer}
      onPress={opens ? onOpen : undefined}
      gathered={{
        look: "note",
        label: show,
        icon: (
          <span className={styles.gatheredNote}>
            <NoteIcon />
          </span>
        ),
      }}
    >
      <NoteIcon />
    </StandPointer>
  )
}

// AI が読んだ伝言の、付けた物が見える所の外にある間のマークポインタ（緑の丸のチェック。押すと付けた物を見せる）
function ReadPointer({ anchor, center }: { anchor: Anchor; center: { x: number; y: number } }) {
  const t = useMessages(kit)
  const show = t("Show {name}", { name: useAnchorName(anchor) })
  return (
    <StandPointer
      center={center}
      size={POINTER}
      label={show}
      className={`${styles.readCheck} ${styles.readPointer}`}
      gathered={{
        look: "read",
        label: show,
        icon: (
          <span className={`${styles.readCheck} ${styles.gatheredRead}`}>
            <ReadCheckIcon />
          </span>
        ),
      }}
    >
      <ReadCheckIcon />
    </StandPointer>
  )
}

// 吹き出しを出す、読まれていない伝言（物の右。入らなければ範囲の右の端で止める）
function BubbleStand({ id, anchors, props }: NoteViewProps) {
  const t = useMessages(kit)
  const anchor = lastAnchor(anchors)
  const open = useOpenNote(id)
  const asks = useNoteAsks(id, "hide")
  return (
    <StandAt anchor={anchor} side="right" turn="none" minRoom={BUBBLE_MIN_W} edgePinned label={t("Note")}>
      <Away pointer={<NotePointer anchor={anchor} center={{ x: POINTER / 2, y: POINTER / 2 }} onOpen={open} />}>
        <Ask items={asks} opens="hover" place="aboveRight">
          {() => (
            <BubbleButton
              text={props.text}
              images={props.images?.length ?? 0}
              workroom={props.workroom}
              onClick={open}
            />
          )}
        </Ask>
      </Away>
    </StandAt>
  )
}

// たたんだ、読まれていない伝言: 物の右上の角に伝言の絵
function FoldedNote({ id, anchors, props }: NoteViewProps) {
  const t = useMessages(kit)
  const anchor = lastAnchor(anchors)
  const open = useOpenNote(id)
  const asks = useNoteAsks(id, "showOrRemove")
  return (
    <AtCorner
      anchor={anchor}
      status={FOLDED_NOTE_STATUS_ID}
      at={props.addedAt}
      pointer={<NotePointer anchor={anchor} center={{ x: POINTER / 2, y: POINTER / 2 }} onOpen={open} />}
    >
      <FoldedAsk asks={asks}>
        <CornerNoteButton
          className={styles.folded}
          label={t("Open note")}
          title={clampChars(props.text, BUBBLE_CHARS)}
          id={id}
          onClick={open}
        >
          <NoteIcon />
        </CornerNoteButton>
      </FoldedAsk>
    </AtCorner>
  )
}

// 乗せて出す問い: hide は「隠す」（吹き出し）、showOrRemove は「表示」「消す」（たたんだ伝言の絵）。変えられない物は出さない
function useNoteAsks(note: string, kind: "hide" | "showOrRemove"): AskItem[] {
  const t = useMessages(kit)
  const run = usePerformOrToast(kit.message("The note was refused"))
  const to = useNoteTo()
  const updatable = useAnnotationAllowed(NOTE_UPDATE.id, { note }, to).ok
  const removable = useAnnotationAllowed(NOTE_REMOVE.id, { note }, to).ok
  const bubble = (on: boolean): AskItem => ({
    question: t(on ? "Show" : "Hide"),
    onYes: () => run(NOTE_UPDATE.id, { note, bubble: on }, to),
    tone: "plain",
  })
  const remove: AskItem = { question: t("Remove"), onYes: () => run(NOTE_REMOVE.id, { note }, to), tone: "danger" }
  return kind === "hide"
    ? updatable
      ? [bubble(false)]
      : []
    : [...(updatable ? [bubble(true)] : []), ...(removable ? [remove] : [])]
}

// たたんだ伝言の絵に乗せて出す問い（角の吹き出しの中なら、吹き出しの広がった向きに出す）
function FoldedAsk({ asks, children }: { asks: readonly AskItem[]; children: ReactNode }) {
  const below = useAtCornerBubble() === "below"
  if (asks.length === 0) return children
  return (
    <Ask items={asks} opens="hover" place={below ? "belowRight" : "aboveRight"}>
      {() => children}
    </Ask>
  )
}

// 角に出す伝言の押す物
function CornerNoteButton({
  className,
  label,
  title,
  id,
  read = false,
  onClick,
  children,
}: {
  className: string | undefined
  label: string
  title: string
  id: string
  read?: boolean
  onClick: (e: MouseEvent<HTMLButtonElement>) => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      title={title}
      data-read={read ? "true" : undefined}
      data-note={id}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

// コーナーステータスの絵（まとめた絵に重ねる。押せない）: たたんだ伝言の絵と既読のチェック
export function FoldedLook() {
  return (
    <span className={styles.folded}>
      <NoteIcon />
    </span>
  )
}
export function ReadCheckLook() {
  return (
    <span className={styles.readCheck}>
      <ReadCheckIcon />
    </span>
  )
}

// 付けた物の上の辺が見える所の外にある間は pointer（マークポインタ）を、そうでなければ children を出す
function Away({ pointer, children }: { pointer: ReactNode; children: ReactNode }) {
  return useStandAway() !== NOT_AWAY ? pointer : children
}

// 伝言の吹き出し: 頭に送り先の鳥の顔（乗せるとワークルームの名前）。添えた画像があれば、文の後ろに数 images だけを出す（絵は開いたスタンドで見る）。鳥の顔の列と文字の列を分け、折り返した行も文字の列の頭にそろえる。幅は BUBBLE_W で、物の右のいつもの位置から範囲の右の端までがそれより狭ければ、右の端に押されてそこまで縮める（BUBBLE_MIN_W まで。左の端は動かない。ステージの外では縮めずに左へ寄せる）
function BubbleButton({
  text,
  images,
  workroom,
  onClick,
}: {
  text: string
  images: number
  workroom: string
  onClick: (e: MouseEvent<HTMLButtonElement>) => void
}) {
  const t = useMessages(kit)
  const room = useStandFacing()?.room ?? BUBBLE_W
  return (
    <button
      type="button"
      className={`${styles.bubble} ${styles.opens}`}
      style={{ width: Math.max(BUBBLE_MIN_W, Math.min(BUBBLE_W, room)) }}
      aria-label={t("Open note")}
      onClick={onClick}
    >
      <span className={styles.head}>
        <span className={styles.faceColumn}>
          <RecipientFace workroom={workroom} size={BUBBLE_FACE} />
        </span>
        <span className={styles.textColumn} data-note-bubble-text>
          <EmojiText text={clampChars(text, BUBBLE_CHARS)} />
          {images > 0 && (
            <span className={styles.imageCount} title={t("{n} images", { n: images })}>
              <EmojiText text={`🖼 ${images.toString()}`} />
            </span>
          )}
        </span>
      </span>
      <BubbleTail />
    </button>
  )
}

// 吹き出しの尾: 吹き出しの左の、物の下の辺の高さ（吹き出しの下の辺より上なら、そこ）から、左へ短く曲がって細る。
// 縁は外側の 2 つの曲線だけに引き、付け根は吹き出しの地で縁を隠す
function BubbleTail() {
  const facing = useStandFacing()
  if (!facing) return null
  const y = facingY(facing.anchor, { x: 0, y: 0 }, facing.size, 6, TAIL_H + 4)
  return (
    <svg
      className={styles.tail}
      aria-hidden="true"
      width={TAIL_W}
      height={TAIL_H}
      viewBox={`0 0 ${TAIL_W.toString()} ${TAIL_H.toString()}`}
      style={{ top: y - TAIL_H }}
    >
      <path className={styles.tailFill} d="M14 0 L14 12 C9 12 4 14 0 16 C4 11 9 6 14 0 Z" />
      <path className={styles.tailEdge} d="M14 12 C9 12 4 14 0 16 C4 11 9 6 14 0" />
    </svg>
  )
}

// AI が読んだ伝言の印のチェック（緑の丸の中）
function ReadCheckIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" data-read-check>
      <path d="M3 6.2l2 2 4-4.4" />
    </svg>
  )
}

// 伝言の絵
function NoteIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" />
    </svg>
  )
}
