// ワークルームの鳥（鳥の顔）。管理者の鳥は頭に金の王冠を重ねる。準備中の参加者の鳥は薄くする。
// 参加済みで生きていない参加者の鳥は、目を閉じて薄くし、右上に吹き出しを添える: 会話が終わった（もう戻らない）なら赤い ×、ほかは眠っている（zzz）。
// 起こす知らせの通り道が切れていても、作業中と分かる（ターンの途中で、最近動いた。base の useWorkingUnreached）参加者の鳥は眠らせず、右上に鈴に斜線の印を添える（許可待ちの「?」が先）。
// 停滞している（作業中のまま動かない。base の stall.ts）参加者の鳥も、眠っている鳥と同じに描き、乗せると動いていない分を出す。
// 起きている参加者の AI のプログラムが、ツールの使用の許可を利用者に求めていて、利用者がまだ答えていなければ（常駐が決める）、右上に黄色い「?」の吹き出しを添え、
// 鳥に乗せると、許可を待っていることと、答える場所（AI の UI が端末かデスクトップのアプリかで言い分ける）を出す。管理者の鳥にも添える（利用者が答えないと進まない）。
// 起きている参加者が、AI のプログラムの自動の判定にツールの使用を断られて止まっていれば（常駐が決める）、同じ所に同じ色の「!」を添え、鳥に乗せるとその事と、見る場所を出す。
// 起きている空き（今の作業が無い。activity が idle）の参加者の鳥は、右上に「…」の吹き出しを添える（すぐ仕事を振れる印）。管理者の鳥は、仕事を配る側なので添えない。
// 右上の吹き出しは 1 つだけで、先に当たる物を出す: 会話が終わった ×、眠っている zz、許可を待っている ?、自動の判定に断られて止まった !、空きの …
// （停滞は作業中のときだけなので、空きと重ならない。許可を待っている間は、常駐が停滞にしない）。
// 未配達のメッセージ（AI 未達）（起こす知らせのキューに溜まったまま AI に渡せない物。常駐が数える）があれば、右下に数の丸を添える（10 以上は 9+）。
// 丸に乗せると、数と、渡すには AI に声をかければよいこと（AI の UI が端末かデスクトップのアプリかで言い分ける）を出す。
// 空室は中が空の点線の丸。様子が分からなければ（ビジターの窓）何も出さない

import type { ReactNode } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { NOT_STALLED, type WorkroomRow } from "../../base"
import {
  AdminCrown,
  BirdFaceView,
  PermissionBalloon,
  Tip,
  useAliveNow,
  useStalledMinutes,
  useWorkingUnreached,
} from "../../base/ui"
import { kit } from "../kit"
import styles from "./Bird.module.css"

const BIRD_SIZE = 22
const WAITING_SHOWN_MAX = 9

// AI の UI ごとの、AI に声をかける場所（未配達のメッセージ（AI 未達）を渡すとき）と、許可の問いに答える場所（どちらも、分からなければ場所を言わない）
const TALK_TO = {
  terminal: "Talk to the AI in its terminal",
  desktop: "Talk to the AI in its app",
  other: "Talk to the AI",
} as const
const ANSWER_AT = {
  terminal: "Answer in the AI's terminal",
  desktop: "Answer in the AI's app",
  other: "Answer the AI",
} as const
const CHECK_AT = {
  terminal: "Check the AI's terminal",
  desktop: "Check the AI's app",
  other: "Check the AI",
} as const
const byUi = <T,>(aiUi: WorkroomRow["aiUi"], texts: { terminal: T; desktop: T; other: T }): T =>
  aiUi === "terminal" ? texts.terminal : aiUi === "desktop" ? texts.desktop : texts.other

// 鳥に「!」を出すとき（自動判定の断りで止まっていて、眠っておらず、許可も待っていない）の説明（出さなければ undefined）
function useDeniedText(row: WorkroomRow): string | undefined {
  const t = useMessages(kit)
  const alive = useAliveNow(row)
  return row.state === "ready" && row.toolDenied && alive && !row.stalled && !row.askingPermission
    ? `${t("Stopped: auto mode refused it")}\n${t(byUi(row.aiUi, CHECK_AT))}`
    : undefined
}

// 鳥に重ねる、押せる「?」（許可の問い）と「!」（自動判定の断り）
export function BirdBalloon({ row, children }: { row: WorkroomRow; children: ReactNode }) {
  const denied = useDeniedText(row)
  return (
    <PermissionBalloon row={row} {...(denied && { denied })}>
      {children}
    </PermissionBalloon>
  )
}

// 鈴に斜線の印（起こす知らせが届かない）
function BellOff() {
  return (
    <svg viewBox="0 0 12 12" width={10} height={10} aria-hidden="true">
      <path
        d="M6 1.4C4.1 1.4 3 2.8 3 4.5 3 6.9 2.1 7.7 1.6 8.4h8.8C9.9 7.7 9 6.9 9 4.5 9 2.8 7.9 1.4 6 1.4zM4.9 9.3a1.15 1.15 0 0 0 2.2 0z"
        fill="currentColor"
      />
      <path d="M1.6 1.6l8.8 8.8" stroke="var(--skin-surface-raised)" strokeWidth={2.6} strokeLinecap="round" />
      <path d="M1.6 1.6l8.8 8.8" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" />
    </svg>
  )
}

export function Bird({ row, size = BIRD_SIZE }: { row: WorkroomRow; size?: number }) {
  const alive = useAliveNow(row)
  const working = useWorkingUnreached(row)
  const stalledMinutes = useStalledMinutes(row)
  const denied = useDeniedText(row)
  const t = useMessages(kit)
  if (row.state === "unknown") return null
  if (row.state === "empty")
    return <span className={styles.empty} style={{ width: size, height: size }} aria-hidden="true" />
  const stalled = row.state === "ready" && alive && stalledMinutes !== NOT_STALLED
  const unreached = row.state === "ready" && !alive && working
  const asleep = row.state === "ready" && !unreached && (!alive || stalled)
  const ended = asleep && !stalled && row.wake === "ended"
  const asking = row.state === "ready" && !asleep && row.askingPermission
  const idle = row.state === "ready" && !asleep && row.activity === "idle" && !row.admin
  const waiting = row.state === "ready" ? row.waitingWakes : 0
  const bird = (
    <span className={styles.wrap} data-preparing={row.state === "preparing"} data-asleep={asleep} data-idle={idle}>
      <AdminCrown admin={row.admin} size={size}>
        <BirdFaceView
          bird={row.room.bird}
          {...(row.room.palette ? { palette: row.room.palette } : {})}
          size={size}
          eyes={asleep ? "closed" : "open"}
        />
      </AdminCrown>
      {ended ? (
        <span className={styles.ended} aria-hidden="true">
          ×
        </span>
      ) : asleep ? (
        <span className={styles.zzz} aria-hidden="true">
          z<span>z</span>
        </span>
      ) : asking ? (
        <span className={styles.asking} aria-hidden="true">
          ?
        </span>
      ) : unreached ? (
        <span className={styles.unreached} aria-hidden="true">
          <BellOff />
        </span>
      ) : denied ? (
        <span className={styles.asking} aria-hidden="true">
          !
        </span>
      ) : idle ? (
        <span className={styles.idle} aria-hidden="true">
          …
        </span>
      ) : null}
      {waiting > 0 && (
        <span className={styles.waiting}>
          <Tip
            text={`${t("{count} undelivered messages", { count: waiting })}\n${t(byUi(row.aiUi, TALK_TO))}`}
            align="start"
          >
            <span className={styles.count} aria-hidden="true">
              {waiting > WAITING_SHOWN_MAX ? `${WAITING_SHOWN_MAX}+` : waiting}
            </span>
          </Tip>
        </span>
      )}
    </span>
  )
  return stalled ? (
    <Tip text={t("No movement for {minutes} min", { minutes: stalledMinutes })} align="start">
      {bird}
    </Tip>
  ) : asking ? (
    <Tip text={`${t("Waiting for permission to use a tool")}\n${t(byUi(row.aiUi, ANSWER_AT))}`} align="start">
      {bird}
    </Tip>
  ) : unreached ? (
    <Tip text={`${t("Working")}\n${t("Notices are not reaching it")}`} align="start">
      {bird}
    </Tip>
  ) : denied ? (
    <Tip text={denied} align="start">
      {bird}
    </Tip>
  ) : (
    bird
  )
}
