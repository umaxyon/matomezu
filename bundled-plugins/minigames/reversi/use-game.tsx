// Read the game the views draw, and whether its waiting time has passed

import { useRecords } from "matomezu/ui"
import { useEffect, useState } from "react"
import { GAME, type Game } from "."
import { endedByOther } from "./game/choices"
import { isPast } from "./game/peer"

// Every game this host keeps
export const useGames = () => useRecords(GAME.id, { where: [] }) as readonly Game[]

// The player of the paired host (1P if both are players of this host)
export const peerPlayer = (game: Game) => game.players.find(p => p.hostId !== undefined) ?? game.players[0]

// The most recently started game (Start plays this again; other games are not kept)
export function useLatestGame(): Game | undefined {
  const games = useRecords(GAME.id, { where: [], order: { key: "startedAt", dir: "desc" }, limit: 1 })
  return games[0] as Game | undefined
}

// The game shown on the screen: the newest game (not shown if it quit; a game with the paired host is shown because the reason it ended is shown on a card)
export function useCurrentGame(): Game | undefined {
  const g = useLatestGame()
  return g && (g.status !== "ended" || (g.peer !== undefined && endedByOther(g.endReason))) ? g : undefined
}

// Whether the time until (ISO) has passed. Redraw when it passes
export function usePassed(until: string | undefined): boolean {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!until) return
    const wait = Date.parse(until) - Date.now()
    if (wait <= 0) return
    const timer = setTimeout(() => setNow(Date.now()), wait + 50)
    return () => clearTimeout(timer)
  }, [until])
  return until !== undefined && isPast(until, Math.max(now, Date.now()))
}
