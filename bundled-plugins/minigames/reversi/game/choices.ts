// ほかのホストとの対局の、画面が使う決まり（React を読まない関数）: 開始のダイアログに並べるホストと選手、対局のあいだ変える設定、戻す設定
import { type Changed, type Game, isActive, type Player } from ".."

export const PLUGIN_ID = "@umaxyon/minigames"
export const UNKNOWN = "unknown"

// ペアリングしたホスト 1 つの様子（PeerLive から使う所だけ）。enabledPlugins は id の並びか、{id} の並び
export interface PeerLook {
  hostId: string
  userLabel: string
  state: string
  workrooms: readonly { name: string; alive: string }[]
  acceptsPluginMessages: boolean | typeof UNKNOWN
  enabledPlugins: readonly (string | { id: string })[] | typeof UNKNOWN
}

// 開始のダイアログのホスト 1 つ: 選べる（ok）・このホストのプラグインメッセージを許可していない（not-allowed。選べない）・古い版で分からない（unknown。選べる）
export interface HostRow {
  hostId: string
  label: string
  can: "ok" | "not-allowed" | "unknown"
  players: readonly { player: Player; name: string; lapsed: boolean }[] // 相手の利用者と、相手のワークルームの AI（lapsed は AI が応答なし。選べない）
}

const hasReversi = (list: PeerLook["enabledPlugins"]) =>
  list === UNKNOWN ? UNKNOWN : list.some(p => (typeof p === "string" ? p : p.id) === PLUGIN_ID)

// 並べるホスト: つながっていて、リバーシが有効か分からないホスト（リバーシの無いホストは並べない）
export function hostRows(peers: readonly PeerLook[]): HostRow[] {
  return peers.flatMap(p => {
    if (p.state !== "connected") return []
    const has = hasReversi(p.enabledPlugins)
    if (has === false) return []
    const can =
      has === UNKNOWN || p.acceptsPluginMessages === UNKNOWN
        ? "unknown"
        : p.acceptsPluginMessages
          ? "ok"
          : "not-allowed"
    return [
      {
        hostId: p.hostId,
        label: p.userLabel,
        can,
        players: [
          { player: { kind: "user", hostId: p.hostId } as Player, name: p.userLabel, lapsed: false },
          ...p.workrooms.map(w => ({
            player: { kind: "ai", workroom: w.name, hostId: p.hostId } as Player,
            name: w.name,
            lapsed: w.alive === "lapsed",
          })),
        ],
      },
    ]
  })
}

// 片方の選手 other を選んでいる時に、もう片方で選べるホスト: other が相手のホストの者なら、このホストだけ（相手のホストは 1 局に 1 つ・片方はいつもこのホスト）
export const hostsFor = (rows: readonly HostRow[], other: Player): readonly HostRow[] =>
  other.hostId === undefined ? rows : []

// ペアリングしたホストの設定（network の paired-host のレコードの使う所）
export interface PairedHostSettings {
  id: string
  hostId: string
  requests: string
  rallyLimit: number
  receiverPayloads: string
}

export const AS_USER = "as-user"
export const ACCEPTED = "accepted"
export const RALLY_FOR_GAME = 50

// 対局のあいだ変える設定（足りていれば undefined）: 相手のホストのプラグインメッセージの許可はいつも。
// このホストの AI が選手なら、相手のホストからの頼みを利用者の頼みとして受ける・AI ラリーの上限も
export function neededSettings(
  players: readonly [Player, Player],
  hosts: readonly PairedHostSettings[],
): Changed | undefined {
  const peer = players.find(p => p.hostId !== undefined)?.hostId
  if (!peer) return undefined
  const h = hosts.find(x => x.hostId === peer)
  if (!h) return undefined
  const aiHere = players.some(p => p.kind === "ai" && p.hostId === undefined)
  const from: Changed["from"] = {}
  const to: Changed["to"] = {}
  if (h.receiverPayloads !== ACCEPTED) {
    from.receiverPayloads = h.receiverPayloads
    to.receiverPayloads = ACCEPTED
  }
  if (aiHere && h.requests !== AS_USER) {
    from.requests = h.requests
    to.requests = AS_USER
  }
  if (aiHere && h.rallyLimit < RALLY_FOR_GAME) {
    from.rallyLimit = h.rallyLimit
    to.rallyLimit = RALLY_FOR_GAME
  }
  return Object.keys(to).length === 0 ? undefined : { pairedHost: h.id, from, to }
}

// 自分で終えたわけ（札を出さない）。ほかは相手か届かなかった事で終わったので、盤に札を出す
const OWN_END = new Set(["ended", "cancelled", "no-response"])
export const endedByOther = (endReason: string | undefined) => endReason !== undefined && !OWN_END.has(endReason)

// 終わったがまだ戻していない対局があれば、戻した後の設定（次の対局が要る設定を、これと比べて決める。戻す役は次の対局に移る）
export function settingsAfterRestore(
  hosts: readonly PairedHostSettings[],
  pending: readonly Changed[],
): PairedHostSettings[] {
  return hosts.map(h => {
    let s: PairedHostSettings = h
    for (const c of pending) if (c.pairedHost === h.id) s = { ...s, ...settingsToRestore(c, s) }
    return s
  })
}

// 戻す設定: 変えた項目のうち、今の値が変えた値のままの物だけ（利用者がその間に自分で変えた項目は戻さない）
export function settingsToRestore(changed: Changed, now: PairedHostSettings | undefined): Changed["from"] {
  if (!now) return {}
  const back: Changed["from"] = {}
  if (changed.to.receiverPayloads !== undefined && now.receiverPayloads === changed.to.receiverPayloads)
    back.receiverPayloads = changed.from.receiverPayloads
  if (changed.to.requests !== undefined && now.requests === changed.to.requests) back.requests = changed.from.requests
  if (changed.to.rallyLimit !== undefined && now.rallyLimit === changed.to.rallyLimit)
    back.rallyLimit = changed.from.rallyLimit
  return back
}

// 反応が無い（自分の番でない時の締め切りを過ぎた）対局か。passed は締め切りを過ぎたか
export const isSilent = (g: Game, passed: boolean) =>
  isActive(g.status) && g.status !== "stopped" && g.waitUntil !== undefined && passed

// 盤に札が要る、相手のホストとの対局か（止まった・反応が無い・相手か届かなかった事で終わって、まだ見ていない）。しおりは、これが要るのにリバーシの画面が隠れている時に出す
export const needsCard = (g: Game, passed: boolean, seenEnded: string | undefined) =>
  g.peer !== undefined &&
  (g.status === "stopped" ||
    isSilent(g, passed) ||
    (g.status === "ended" && endedByOther(g.endReason) && seenEnded !== g.id))

// 終わった対局 g のために変えた設定をどうするか: wait（設定のレコードがまだ届いていない）・hand-over（同じホストの設定を使う対局が続いているので戻さず役を渡す）・
// restore（back の項目を戻す。空なら戻す物は無い）。どれも済めば restored を残す（wait のほかは）
export type RestorePlan = { kind: "wait" } | { kind: "hand-over" } | { kind: "restore"; back: Changed["from"] }
export function restorePlan(
  g: Game,
  games: readonly Game[],
  hosts: readonly PairedHostSettings[],
): RestorePlan | undefined {
  const changed = g.changed
  if (!changed || g.restored || isActive(g.status)) return undefined
  const now = hosts.find(h => h.id === changed.pairedHost)
  if (!now) return { kind: "wait" }
  if (games.some(o => o.id !== g.id && isActive(o.status) && o.changed?.pairedHost === changed.pairedHost))
    return { kind: "hand-over" }
  return { kind: "restore", back: settingsToRestore(changed, now) }
}
