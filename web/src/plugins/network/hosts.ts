// ほかのホストの行の中身: ペアリングしたホストのレコードに、常駐だけが持つ様子（つながっているか・出す名前など）をホスト id で重ねる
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
  // 常駐の様子がまだ届いていなければ（入口を開け閉めしている間は届くのが遅れる）、ペアリングしたときのホスト名と、行はペアリングしたときの利用者名（無ければホスト名）
  label: string
  userLabel: string
}

export const hostRows = <L extends LiveName>(records: readonly PairedHost[], live: readonly L[]): HostRow<L>[] =>
  records.map(record => {
    const l = live.find(x => x.hostId === record.hostId)
    return {
      record,
      live: l,
      label: l?.label || record.nameAtPairing,
      userLabel: l?.userLabel || record.userNameAtPairing || record.nameAtPairing,
    }
  })

// 番地:ポートの番地だけ（IPv6 の角括弧も外す）
export const ipOf = (addr: string): string => addr.slice(0, addr.lastIndexOf(":")).replace(/^\[|\]$/g, "")
