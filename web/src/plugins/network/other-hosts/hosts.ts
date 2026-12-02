// ほかのホストの行の中身: ペアリングしたホストのレコードに、常駐だけが持つ様子（つながっているか・出す名前など）をホスト id で重ねる。
// ホスト id から見せる鍵の印（shownHostKey）も置く
import type { PairedHost } from "../pairing"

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
  // 常駐の様子がまだ届いていなければ（入口を開け閉めしている間は届くのが遅れる）、レコードが持つ最後に聞いたホスト名と、行は最後に聞いた利用者名（無ければホスト名）
  label: string
  userLabel: string
}

export const hostRows = <L extends LiveName>(records: readonly PairedHost[], live: readonly L[]): HostRow<L>[] =>
  records.map(record => {
    const l = live.find(x => x.hostId === record.hostId)
    return {
      record,
      live: l,
      label: l?.label || record.name,
      userLabel: l?.userLabel || record.userName || record.name,
    }
  })

// つながっていないホストの行（片付けの候補）
export const notConnected = <L extends { state: string }>(rows: readonly HostRow<L>[]): HostRow<L>[] =>
  rows.filter(r => r.live?.state !== "connected")

// 片付けで前もって選んでおく、最後につながってからの長さ
const STALE_AFTER = 7 * 24 * 60 * 60 * 1000

// 行のうち、時刻 now（ミリ秒）に最後につながってから STALE_AFTER より経った物のレコードの id
export const staleIds = (rows: readonly HostRow<unknown>[], now: number): string[] =>
  rows.filter(r => now - Date.parse(r.record.lastConnectedAt) > STALE_AFTER).map(r => r.record.id)

// 番地:ポートの番地だけ（IPv6 の角括弧も外す）
export const ipOf = (addr: string): string => addr.slice(0, addr.lastIndexOf(":")).replace(/^\[|\]$/g, "")

// 鍵の印に見せる桁数（ホスト id の頭から）
const SHOWN_DIGITS = 16

// 鍵の印: ホスト id の頭 16 桁を大文字で 4 桁ずつ区切り、続きがあることを … で示す（例 7F3A 91C2 0B5E D4A8 …）
export const shownHostKey = (hostId: string): string =>
  `${(
    hostId
      .slice(0, SHOWN_DIGITS)
      .toUpperCase()
      .match(/.{1,4}/g) ?? []
  ).join(" ")} …`
