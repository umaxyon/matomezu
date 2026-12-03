// ワークルームの鳥（鳥の顔）。管理者の鳥は頭に金の王冠を重ねる。準備中の参加者の鳥は薄くする。
// 参加済みで生きていない参加者の鳥は、目を閉じて薄くし、右上に吹き出しを添える: 会話が終わった（もう戻らない。退室させてよい）なら赤い ×、ほかは眠っている（zzz）。
// 空室は中が空の点線の丸。様子が分からなければ（ビジターの窓）何も出さない
import type { WorkroomRow } from "../../base"
import { AdminCrown, BirdFaceView, useAliveNow } from "../../base/ui"
import styles from "./Bird.module.css"

const BIRD_SIZE = 22

export function Bird({ row, size = BIRD_SIZE }: { row: WorkroomRow; size?: number }) {
  const alive = useAliveNow(row)
  if (row.state === "unknown") return null
  if (row.state === "empty")
    return <span className={styles.empty} style={{ width: size, height: size }} aria-hidden="true" />
  const asleep = row.state === "ready" && !alive
  const ended = asleep && row.wake === "ended"
  return (
    <span className={styles.wrap} data-preparing={row.state === "preparing"} data-asleep={asleep}>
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
      ) : null}
    </span>
  )
}
