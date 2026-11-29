// ほかのホストの行の中身: ペアリングしたホストのレコードに、常駐だけが持つ様子（つながっているか・出す名前など）をホスト id で重ねる。
// と、ペアリングの前のホスト（見つけた・頼んだ・頼まれた）に出す名前
import type { PairedHost } from "./pairing"

// 常駐だけが持つ様子（base の PeerLive）の、行に使う所
interface LiveName {
  hostId: string
  label: string
  userLabel: string
}

export interface HostRow<L> {
  record: PairedHost
  live: L | undefined
  // ホストエイリアス（選んだときの詳しい所・ダイアログの頭に出す）と、参加者リストの行に出す名前。どちらも常駐が組む。
  // 常駐の様子がまだ届いていなければ、ペアリングしたときの名前から組む（ほかのホストとの重なりは見ない）
  label: string
  userLabel: string
}

export const hostRows = <L extends LiveName>(records: readonly PairedHost[], live: readonly L[]): HostRow<L>[] =>
  records.map(record => {
    const l = live.find(x => x.hostId === record.hostId)
    return {
      record,
      live: l,
      label: l?.label || aliasOf(record.nameAtPairing, record.userNameAtPairing, record.hostId),
      userLabel: l?.userLabel || record.userNameAtPairing || record.nameAtPairing,
    }
  })

// aliasOf は、ペアリングの前のホストに出す名前: ホストエイリアスと同じ形（利用者名@ホスト名 鍵の印の頭 4 字。利用者名が無ければホスト名と頭）。
// 常駐の labelsLocked（internal/server/peer_message.go）と同じ形で、ペアリングしたホストどうしの重なりで頭を伸ばすのは常駐だけ
export const aliasOf = (name: string, userName: string, hostId: string): string =>
  `${userName ? `${userName}@` : ""}${name} ${hostId.slice(0, 4).toUpperCase()}`

// 番地:ポートの番地だけ（IPv6 の角括弧も外す）
export const ipOf = (addr: string): string => addr.slice(0, addr.lastIndexOf(":")).replace(/^\[|\]$/g, "")
