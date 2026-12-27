// 読み直しをまたいで運ぶ物（Carried）の形と、置くとき（keepCarried）・読むとき（carriedOf）の扱い

import type { UnreadableNotice } from "../core/library-settle"
import { type Unfinished, unfinishedOf } from "../core/unfinished"
import type { DoneBulk } from "../store/state"
import { movedOf, NoticeSchema, UnconfirmedSchema } from "./server-schemas"

// 読み直しをまたいで運ぶ物: 読み直す前に知らされた、読めない物のフォルダへ移った・戻った物の知らせ（notice）と、書きかけ置き場の書きかけ（unfinished）と、
// まだ確かめられていなかったアクションバルク（unconfirmed）と、置き場に入らずに運べなかったアクションバルクの数（dropped）
export interface Carried {
  notice?: UnreadableNotice
  unfinished: readonly Unfinished[]
  unconfirmed?: Unconfirmed
  dropped?: number
}
// input は、内蔵ブラウザの窓で、利用者が押した時の番号（pane.ts）
export interface UnconfirmedBulk {
  key: string
  done: DoneBulk
  input?: string
}
export interface Unconfirmed {
  dataVersion: number // バルクを書いた窓が開いたときの、常駐のデータの形
  restored?: string // バルクを書いた窓が開いたときの、常駐のデータを入れ替えた印
  bulks: readonly UnconfirmedBulk[]
}

// 読み直す前の窓が運んだ物 carried（形に合わない所は無い）
export function carriedOf(carried: string | undefined): Carried {
  if (carried === undefined) return { unfinished: [] }
  let read: { notice?: unknown; unfinished?: unknown; unconfirmed?: unknown; dropped?: unknown }
  try {
    read = JSON.parse(carried)
  } catch {
    return { unfinished: [] }
  }
  const notice = NoticeSchema.safeParse(read?.notice)
  const unconfirmed = UnconfirmedSchema.safeParse(read?.unconfirmed)
  const dropped = typeof read?.dropped === "number" && read.dropped > 0 ? read.dropped : 0
  return {
    ...(notice.success
      ? {
          notice: {
            ...notice.data,
            moved: movedOf(notice.data.moved),
          },
        }
      : {}),
    unfinished: unfinishedOf(read?.unfinished),
    ...(unconfirmed.success && unconfirmed.data.bulks.length > 0
      ? { unconfirmed: unconfirmed.data as unknown as Unconfirmed }
      : {}),
    ...(dropped ? { dropped } : {}),
  }
}

// 運ぶ物 carry（Carried の JSON）を set で置く。置き場に入らなければ、まだ確かめられていなかったアクションバルクを外して数だけにし、
// それでも入らなければ知らせだけを置く（それも入らなければ何も運ばない）
export function keepCarried(carry: string, set: (value: string) => void): void {
  const read = JSON.parse(carry) as Partial<Carried>
  const dropped = (read.dropped ?? 0) + (read.unconfirmed?.bulks.length ?? 0)
  const counted = dropped > 0 ? { dropped } : {}
  const tries = [
    carry,
    JSON.stringify({ ...read, unconfirmed: undefined, ...counted }),
    JSON.stringify({ notice: read.notice, ...counted }),
  ]
  for (const value of tries) {
    try {
      set(value)
      return
    } catch {}
  }
}
