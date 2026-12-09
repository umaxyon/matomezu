// ワークルームの鳥（鳥の顔）。管理者の鳥は頭に金の王冠を重ねる。準備中の参加者の鳥は薄くする。
// 参加済みで生きていない参加者の鳥は、目を閉じて薄くし、右上に吹き出しを添える: 会話が終わった（もう戻らない）なら赤い ×、ほかは眠っている（zzz）。
// 停滞している（作業中のまま動かない。base の stall.ts）参加者の鳥も、眠っている鳥と同じに描き、乗せると動いていない分を出す。
// 起きている空き（今の作業が無い。activity が idle）の参加者の鳥は、右上に「…」の吹き出しを添える（すぐ仕事を振れる印）。管理者の鳥は、仕事を配る側なので添えない。
// 右上の吹き出しは 1 つだけ: 眠っている・会話が終わった鳥は、空きでも zz か × を出す（停滞は作業中のときだけなので、空きと重ならない）。
// 届いていない知らせ（起こす知らせの行列に溜まったまま AI に渡せない物。常駐が数える）があれば、右下に数の丸を添える（10 以上は 9+）。
// 丸に乗せると、数と、渡すには AI に声をかければよいこと（AI の UI が端末かデスクトップのアプリかで言い分ける）を出す。
// 空室は中が空の点線の丸。様子が分からなければ（ビジターの窓）何も出さない

import { useMessages } from "../../../plugin-api/ui"
import { NOT_STALLED, type WorkroomRow } from "../../base"
import { AdminCrown, BirdFaceView, Tip, useAliveNow, useStalledMinutes } from "../../base/ui"
import { kit } from "../kit"
import styles from "./Bird.module.css"

const BIRD_SIZE = 22
const WAITING_SHOWN_MAX = 9

// 届いていない知らせを渡すには、AI に声をかける場所（AI の UI。分からなければ場所を言わない）
const talkTo = (aiUi: WorkroomRow["aiUi"]) =>
  aiUi === "terminal"
    ? "Talk to the AI in its terminal"
    : aiUi === "desktop"
      ? "Talk to the AI in its app"
      : "Talk to the AI"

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
      ) : idle ? (
        <span className={styles.idle} aria-hidden="true">
          …
        </span>
      ) : null}
      {waiting > 0 && (
        <span className={styles.waiting}>
          <Tip
            text={`${t("Notices not delivered: {count}", { count: waiting })}\n${t(talkTo(row.aiUi))}`}
            align="start"
            unclipped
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
    <Tip text={t("No movement for {minutes} min", { minutes: stalledMinutes })} align="start" unclipped>
      {bird}
    </Tip>
  ) : (
    bird
  )
}
