// ワークルームの鳥（鳥の顔）。管理者の鳥は頭に金の王冠を重ねる。準備中の参加者の鳥は薄くする。
// 参加済みで生きていない参加者の鳥は、目を閉じて薄くし、右上に吹き出しを添える: 会話が終わった（もう戻らない）なら赤い ×、ほかは眠っている（zzz）。
// 停滞している（作業中のまま動かない。base の stall.ts）参加者の鳥も、眠っている鳥と同じに描き、乗せると動いていない分を出す。
// 起きている参加者の AI のプログラムが、ツールの使用の許可を利用者に求めていて、利用者がまだ答えていなければ（常駐が決める）、右上に黄色い「?」の吹き出しを添え、
// 鳥に乗せると、許可を待っていることと、答える場所（AI の UI が端末かデスクトップのアプリかで言い分ける）を出す。管理者の鳥にも添える（利用者が答えないと進まない）。
// 起きている参加者が、AI のプログラムの自動の判定にツールの使用を断られて止まっていれば（常駐が決める）、同じ所に同じ色の「!」を添え、鳥に乗せるとその事と、許せる場所を出す。
// 起きている空き（今の作業が無い。activity が idle）の参加者の鳥は、右上に「…」の吹き出しを添える（すぐ仕事を振れる印）。管理者の鳥は、仕事を配る側なので添えない。
// 右上の吹き出しは 1 つだけで、先に当たる物を出す: 会話が終わった ×、眠っている zz、許可を待っている ?、自動の判定に断られて止まった !、空きの …
// （停滞は作業中のときだけなので、空きと重ならない。許可を待っている間は、常駐が停滞にしない）。
// 未配達のメッセージ（AI 未達）（起こす知らせのキューに溜まったまま AI に渡せない物。常駐が数える）があれば、右下に数の丸を添える（10 以上は 9+）。
// 丸に乗せると、数と、渡すには AI に声をかければよいこと（AI の UI が端末かデスクトップのアプリかで言い分ける）を出す。
// 空室は中が空の点線の丸。様子が分からなければ（ビジターの窓）何も出さない

import { useMessages } from "../../../plugin-api/ui"
import { NOT_STALLED, type WorkroomRow } from "../../base"
import { AdminCrown, BirdFaceView, Tip, useAliveNow, useStalledMinutes } from "../../base/ui"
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
const ALLOW_AT = {
  terminal: "You can allow it in the AI's terminal",
  desktop: "You can allow it in the AI's app",
  other: "You can allow it where the AI runs",
} as const
const byUi = <T,>(aiUi: WorkroomRow["aiUi"], texts: { terminal: T; desktop: T; other: T }): T =>
  aiUi === "terminal" ? texts.terminal : aiUi === "desktop" ? texts.desktop : texts.other

export function Bird({ row, size = BIRD_SIZE }: { row: WorkroomRow; size?: number }) {
  const alive = useAliveNow(row)
  const stalledMinutes = useStalledMinutes(row)
  const t = useMessages(kit)
  if (row.state === "unknown") return null
  if (row.state === "empty")
    return <span className={styles.empty} style={{ width: size, height: size }} aria-hidden="true" />
  const stalled = row.state === "ready" && alive && stalledMinutes !== NOT_STALLED
  const asleep = row.state === "ready" && (!alive || stalled)
  const ended = asleep && !stalled && row.wake === "ended"
  const asking = row.state === "ready" && !asleep && row.askingPermission
  const denied = row.state === "ready" && !asleep && !asking && row.toolDenied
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
  ) : denied ? (
    <Tip text={`${t("Stopped: auto mode refused it")}\n${t(byUi(row.aiUi, ALLOW_AT))}`} align="start">
      {bird}
    </Tip>
  ) : (
    bird
  )
}
