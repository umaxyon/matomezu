// Rules the screen uses for a game with another host (functions that do not read React): the hosts and players listed in the start dialog, the settings changed during the game, and the settings restored
import { type Changed, type Game, goesOnWithPeer, isActive, type Player } from "../record"

export const PLUGIN_ID = "@umaxyon/minigames"
export const UNKNOWN = "unknown"

// The state of one paired host (only the parts used from PeerLive). enabledPlugins is a list of ids, or a list of {id}
export interface PeerLook {
  hostId: string
  userLabel: string
  state: string
  workrooms: readonly { name: string; alive: string }[]
  acceptsPluginMessages: boolean | typeof UNKNOWN
  enabledPlugins: readonly (string | { id: string })[] | typeof UNKNOWN
}

// One host in the start dialog: can be chosen (ok), does not allow this host's plugin messages (not-allowed; cannot be chosen), unknown because of an old version (unknown; can be chosen)
export interface HostRow {
  hostId: string
  label: string
  can: "ok" | "not-allowed" | "unknown"
  players: readonly { player: Player; name: string; lapsed: boolean }[] // the other side's user and the AI of the other side's workroom (lapsed means the AI does not respond; cannot be chosen)
}

const hasReversi = (list: PeerLook["enabledPlugins"]) =>
  list === UNKNOWN ? UNKNOWN : list.some(p => (typeof p === "string" ? p : p.id) === PLUGIN_ID)

// The hosts to list: hosts that are connected and where it is not known whether reversi is enabled (hosts without reversi are not listed)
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

// The player of the paired host (1P if both are players of this host)
export const peerPlayer = (game: Game): Player => game.players.find(p => p.hostId !== undefined) ?? game.players[0]

// The game the board shows: a game that goes on with the paired host, else the most recently started
export function gameOnBoard(games: readonly Game[]): Game | undefined {
  const newestFirst = [...games].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  return newestFirst.find(goesOnWithPeer) ?? newestFirst[0]
}

// The hosts that can be chosen on one side when the other player other is chosen: if other is a player of the paired host, only this host (there is one paired host per game, and one side is always this host)
export const hostsFor = (rows: readonly HostRow[], other: Player): readonly HostRow[] =>
  other.hostId === undefined ? rows : []

// The settings of the paired host (the parts used from the paired-host record of network)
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

// The settings to change during the game (undefined if already enough): always the paired host's permission for plugin messages.
// If an AI of this host is a player, also accepting requests from the paired host as the user's requests, and the limit of the AI rally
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

// Ended by oneself (no card is shown). Others ended by the other side or by an undelivered letter, so a card is shown on the board
const OWN_END = new Set(["ended", "cancelled", "no-response"])
export const endedByOther = (endReason: string | undefined) => endReason !== undefined && !OWN_END.has(endReason)

// If there is a game that ended but has not been restored, the settings after restoring (the next game decides the settings it needs by comparing with this; the role of restoring moves to the next game)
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

// The settings to restore: of the changed items, only those whose current value is still the changed value (items the user changed by themselves meanwhile are not restored)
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

// Whether the game has no response (the deadline for when it is not one's own turn has passed). passed is whether the deadline has passed
export const isSilent = (g: Game, passed: boolean) =>
  isActive(g.status) && g.status !== "stopped" && g.waitUntil !== undefined && passed

// Whether it is a game with the paired host that needs a card on the board (stopped, no response, or ended by the other side or an undelivered letter, and not yet seen). The bookmark is shown when this is needed but the reversi screen is hidden
export const needsCard = (g: Game, passed: boolean, seenEnded: string | undefined) =>
  g.peer !== undefined &&
  (g.status === "stopped" ||
    isSilent(g, passed) ||
    (g.status === "ended" && endedByOther(g.endReason) && seenEnded !== g.id))

// What to do with the settings changed for the ended game g: wait (the settings record has not arrived yet), hand-over (a game that uses the same host's settings continues, so do not restore but hand over the role),
// restore (restore the items in back; if empty, nothing to restore). When any is done, keep restored (except for wait)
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
