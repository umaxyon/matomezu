// Read the game the views draw, and whether its waiting time has passed

import { useRecords } from "matomezu/ui"
import { useEffect, useMemo, useState } from "react"
import { GAME, type Game } from "."
import { endedByOther, gameOnBoard } from "./game/choices"
import { isPast } from "./game/peer"

// Every game this host keeps
export const useGames = () => useRecords(GAME.id, { where: [] }) as readonly Game[]

// The game of the board, also when it ended (Start plays it again if it is a game of this host)
export function useBoardGame(): Game | undefined {
  const games = useGames()
  return useMemo(() => gameOnBoard(games), [games])
}

// The game shown on the screen: the game of the board (not shown if it quit; a game with the paired host is shown because the reason it ended is shown on a card)
export function useCurrentGame(): Game | undefined {
  const g = useBoardGame()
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
