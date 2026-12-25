// チケットのチケットカード（レーンの中の 1 枚）: 番号（プレフィクス＋番号。ストーリーがあればその番号と # を頭に付ける）・名前・タグのバッヂ・優先度の印と右下のチケットボリュームの分銅（プロジェクトの cardShows が出すときだけ。見積もっていないチケットボリュームは出さない）・右上に担当の鳥。
// 大きさ（チケットサイズ）で形が変わる: large は名前を折り返し（行数の上限は無い）、medium は名前を 1 行で … で切り、どちらもタグを 2 行まで折り返す。small は番号と名前の 1 行だけ（… で切る）。
// タグはプロジェクトの順で、入らない分は「+N」
// 押す（クリック・Space）か Enter でチケットスクリーンを開く（鳥ツールの間は、押すとスタンドを出し、Enter は開く。上下に分けて見せていれば閉じる。開き方は useOpenTicket の card）。右クリックでチケットカードのメニュー（ticket-context）を開く。上下に分けて見せているチケットのカードは色を付ける（data-open）。
// チケットカードには data-card（チケットの id）と、そのチケットのアンカー（チケットの id）を付ける
import { type MouseEvent, memo, useMemo, useState } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { EmojiText, joinRefs, OneLineText, type useAnchorRef } from "../../base/ui"
import { kit } from "../kit"
import type { CardShows, CardSize } from "../project"
import type { Ticket } from "../ticket"
import { AssigneeStack } from "./AssigneeStack"
import { CardTags } from "./CardTags"
import type { cardObserver } from "./card-observer"
import { estimatedCardHeight } from "./card-window"
import styles from "./LaneView.module.css"
import { PRIORITIES, type TagRecord, VOLUMES, type WorkroomRecord } from "./shown"

// 優先度の棒の形（SVG の単位）: どの棒も同じ太さで描けるよう、CSS の px ではなく SVG で描く
const BAR_WIDTH = 2
const BAR_PITCH = 3.2
const BAR_TOP = 10
const barHeight = (i: number) => 3 + i * 1.75

// チケットボリュームの分銅の一辺（px）: xs から xl へ 2px ずつ大きくする（none は出さない）
const weightSize = (volume: (typeof VOLUMES)[number]) => 4 + VOLUMES.indexOf(volume) * 2
// 分銅の下の段の名前の字の高さ（px）。SVG の字にして、ブラウザの最小の文字サイズに掛からないようにする
const VOLUME_TEXT = 8

// カードの操作（レーンが 1 つ作って全部のカードに渡す。カードごとに、開いているスクリーンやメニューの置き場を読まないため）: 開く・メニューを開く・アンカーを付ける
export interface CardActions {
  observe: ReturnType<typeof cardObserver> | undefined
  open(ticket: string): void
  menu(e: MouseEvent, ticket: string): void
  anchor(ticket: string): ReturnType<ReturnType<typeof useAnchorRef>>
}

// ボードが描き直しても、渡す値が同じカードは描き直さない（ボードはチケットの数だけカードを持つ）。
// ストアから読む物（上下に分けて見せているか・照らしているか・カレントチケットにしているワークルーム）も、レーンが読んで値で渡す
export const TicketCardView = memo(function TicketCardView({
  initial,
  seeking,
  size,
  shows,
  ticket,
  label,
  tags,
  assignees,
  working,
  open,
  lit,
  actions,
  tour,
}: {
  initial: boolean
  seeking: boolean
  size: CardSize
  shows: CardShows
  ticket: Ticket
  label: string // 番号の見せ方（ストーリーがあれば S01#P-0001）
  tags: readonly TagRecord[]
  assignees: readonly WorkroomRecord[]
  working: ReadonlySet<string> // このチケットをカレントチケットにしているワークルームの id
  open: boolean // このチケットを上下に分けて見せている
  lit: boolean // ボードの案内がこのカードを照らしている
  actions: CardActions
  tour?: ((el: HTMLDivElement | null) => void) | undefined // 使い方のツアーのランドマーク（最初のレーンの、最初のカードの物だけ。練習用のプロジェクトでは、どのレーンでも最初のカード）
}) {
  const anchor = actions.anchor(ticket.id)
  const [near, setNear] = useState(initial)
  const [focused, setFocused] = useState(false)
  // 画面外で高さが変わる編集があれば、見張りを付け直し、古い実測値を捨てる
  const tagNames = tags.map(tag => tag.name).join("\n")
  const volumeShown = shows.volume && ticket.volume !== "none"
  // biome-ignore lint/correctness/useExhaustiveDependencies: 高さに関わる値が変わるたびに測り直す
  const attach = useMemo(() => {
    const watch = (el: HTMLDivElement | null) => (el ? actions.observe?.(el, setNear) : undefined)
    return joinRefs<HTMLDivElement>(anchor, watch, ...(tour ? [tour] : []))
  }, [anchor, actions, tour, size, ticket.name, tagNames, shows.priority, volumeShown])
  // 鳥が行き先を探す前と、練習用のカードをツアーが指す前にも、実物を用意する
  const drawn = !actions.observe || near || focused || seeking || tour !== undefined
  const show = () => actions.open(ticket.id)
  return (
    // biome-ignore lint/a11y/useSemanticElements: 中に担当の鳥など押せる物を持つので、button にはできない
    <div
      ref={attach}
      className={drawn ? styles.card : styles.space}
      data-card={drawn ? ticket.id : undefined}
      data-card-space={drawn ? undefined : ticket.id}
      style={
        drawn
          ? undefined
          : { height: `var(--card-measured, ${estimatedCardHeight(size, ticket.name, tags.length, shows.priority)}px)` }
      }
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      aria-label={drawn ? undefined : `${label} ${ticket.name}`}
      data-size={size}
      data-lit={lit}
      data-open={open}
      aria-pressed={open}
      role="button"
      tabIndex={0}
      onClick={show}
      onContextMenu={e => actions.menu(e, ticket.id)}
      onKeyDown={e => {
        if (e.target !== e.currentTarget) return
        // Enter はいつもチケットスクリーンを開く。Space は押す（click を起こすので、鳥ツールの間は鳥ツールのレイヤーが受けてスタンドを出す）
        if (e.key === "Enter") {
          e.preventDefault()
          show()
        } else if (e.key === " ") {
          e.preventDefault()
          e.currentTarget.click()
        }
      }}
    >
      {!drawn ? null : size === "small" ? (
        <span className={styles.cardLine}>
          <span className={styles.cardId}>{label}</span> <EmojiText text={ticket.name} />
        </span>
      ) : (
        <>
          {assignees.length > 0 ? (
            <span className={styles.assignee}>
              <AssigneeStack rooms={assignees} working={working} />
            </span>
          ) : null}
          <span className={styles.cardId}>{label}</span>
          {size === "large" ? (
            <span className={styles.cardName}>
              <EmojiText text={ticket.name} />
            </span>
          ) : (
            <OneLineText text={ticket.name} />
          )}
          <span className={styles.foot} data-volume={volumeShown || undefined}>
            <CardTags tags={tags} />
            {shows.priority ? <PriorityMark priority={ticket.priority} /> : null}
          </span>
          {volumeShown ? <VolumeMark volume={ticket.volume} /> : null}
        </>
      )}
    </div>
  )
}, sameProps)

// 渡す値が同じか: 並び（タグ・担当）は 1 つずつ、ほかはそのものを比べる（ボードは描くたびに並びを作り直す）
function sameProps(a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, unknown>>): boolean {
  return Object.keys(a).every(k => {
    const x = a[k]
    const y = b[k]
    if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v, i) => v === y[i])
    return x === y
  })
}

// 優先度の印: 段の名前と、段の数だけ色が付く 5 本の棒（名前の長さで棒の位置がずれないよう、棒を右端に置く。棒の下と字の下をそろえ、行ではタグのバッヂの下ともそろえる）
function PriorityMark({ priority }: { priority: (typeof PRIORITIES)[number] }) {
  const t = useMessages(kit)
  const level = PRIORITIES.indexOf(priority)
  const name = t(`priority ${priority}`)
  return (
    <span className={styles.priority} title={t("Priority {name}", { name })}>
      <span className={styles.priorityName}>{name}</span>
      <svg className={styles.bars} viewBox={`0 0 ${BAR_PITCH * PRIORITIES.length} ${BAR_TOP}`} aria-hidden="true">
        {PRIORITIES.map((p, i) => (
          <rect
            key={p}
            x={i * BAR_PITCH}
            y={BAR_TOP - barHeight(i)}
            width={BAR_WIDTH}
            height={barHeight(i)}
            rx={0.5}
            data-on={i <= level}
          />
        ))}
      </svg>
    </span>
  )
}

// チケットボリュームの印: 段で大きさの変わる分銅と、その下の段の名前。カードの右下の隅に置き、カードの下の行の高さを変えない
function VolumeMark({ volume }: { volume: (typeof VOLUMES)[number] }) {
  const t = useMessages(kit)
  const name = t(`volume ${volume}`)
  const size = weightSize(volume)
  const textWidth = name.length * VOLUME_TEXT * 0.7 + 2
  return (
    <span className={styles.volume} title={t("Volume {name}", { name })} data-volume={volume}>
      <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <circle className={styles.weightRing} cx={8} cy={3.2} r={2.2} />
        <path className={styles.weightBody} d="M4.2 5.6 H11.8 L14.5 15.2 H1.5 Z" />
      </svg>
      <svg width={textWidth} height={VOLUME_TEXT} viewBox={`0 0 ${textWidth} ${VOLUME_TEXT}`} aria-hidden="true">
        <text
          className={styles.volumeName}
          x={textWidth / 2}
          y={VOLUME_TEXT * 0.85}
          textAnchor="middle"
          fontSize={VOLUME_TEXT}
        >
          {name}
        </text>
      </svg>
    </span>
  )
}
