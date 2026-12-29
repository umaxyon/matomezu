import { NO_MARQUEE, useActions, useArrivalMarquee, useRecords } from "matomezu/ui"
import { useEffect, useRef } from "react"
import { kit } from "../kit"
import { GAME, GAME_RESTORED, type Game, isActive } from "."
import { type RestorePlan, restorePlan } from "./game/choices"
import { useLooks } from "./look"
import { settingSteps, usePairedHostSettings } from "./paired-host"

// The invisible part at the root of the window: when a game arrives, run the marquee; and restore, as the user's operation, the settings changed for an ended game (only the items whose current value is still the changed value).
// If a game that uses the same host's settings continues, do not restore but hand over the role of restoring (keep only restored). If the settings record has not arrived yet, wait.
// A window does not send the same of the two again while the game stays ended: when the host refuses, the game keeps no restored, and the next window that opens tries again
export function ReversiWatch() {
  const { runBulk } = useActions()
  const lookOf = useLooks()
  const games = useRecords(GAME.id, { where: [] }) as readonly Game[]
  const settings = usePairedHostSettings()
  const tried = useRef(new Map<string, RestorePlan["kind"]>()) // the game's id → what was tried since it ended
  const invites = games.filter(g => g.status === "awaiting-user")
  useArrivalMarquee(invites, came => {
    const g = came[0]
    if (!g) return NO_MARQUEE
    const from = lookOf(g.players.find(p => p.hostId !== undefined) ?? g.players[0]).name
    return { message: kit.message("A game came from {name}"), params: { name: from } }
  })
  useEffect(() => {
    for (const g of games) {
      const plan = restorePlan(g, games, settings)
      const changed = g.changed
      if (isActive(g.status)) tried.current.delete(g.id)
      if (!plan || plan.kind === "wait" || !changed || tried.current.get(g.id) === plan.kind) continue
      tried.current.set(g.id, plan.kind)
      const done = runBulk([
        ...(plan.kind === "restore" ? settingSteps(changed.pairedHost, plan.back) : []),
        { action: GAME_RESTORED.id, args: {}, on: { record: g.id }, fill: [] },
      ])
      // Refused in the window, nothing was sent: try again when a game or the settings change
      if (!done.ok) tried.current.delete(g.id)
    }
  }, [games, settings, runBulk])
  return null
}
