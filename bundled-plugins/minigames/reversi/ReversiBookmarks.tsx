import {
  type Bookmark,
  LETTER_ICON,
  useMessages,
  useOpenDialogInRecentStage,
  useRecords,
  useShowBookmarks,
} from "matomezu/ui"
import { useEffect, useMemo, useState } from "react"
import { kit } from "../kit"
import { ACCEPT_DIALOG, GAME, type Game } from "."
import { needsCard } from "./game/choices"
import { useBoardShown, useShowReversi } from "./show-reversi"
import { useLatestGame, usePassed } from "./use-game"

// Bookmark: a game that arrived from the paired host (pressing it opens the accept dialog), and a game that needs a card on the board (no response or stopped; pressing it opens the reversi screen)
export function ReversiBookmarks() {
  const t = useMessages(kit)
  const open = useOpenDialogInRecentStage()
  const showReversi = useShowReversi()
  const games = useRecords(GAME.id, { where: [] }) as readonly Game[]
  const latest = useLatestGame()
  const passed = usePassed(latest?.waitUntil)
  const shown = useBoardShown()
  // A card for an ended game is not made a bookmark once seen
  const [seen, setSeen] = useState<string | undefined>()
  useEffect(() => {
    if (shown && latest?.status === "ended") setSeen(latest.id)
  }, [shown, latest])
  const bookmarks = useMemo((): Bookmark[] => {
    const invites = games.filter(g => g.status === "awaiting-user")
    const marks: Bookmark[] = invites.map(g => ({
      key: g.id,
      at: g.startedAt,
      title: t("A game came"),
      face: LETTER_ICON,
      open: () => open(ACCEPT_DIALOG.id, { game: g.id }),
    }))
    if (latest && needsCard(latest, passed, seen) && !shown)
      marks.push({
        key: `${latest.id}-card`,
        at: latest.waitUntil ?? latest.startedAt,
        title: t("Reversi"),
        face: <ReversiIcon />,
        open: showReversi,
      })
    return marks
  }, [games, latest, passed, shown, seen, t, open, showReversi])
  useShowBookmarks(bookmarks)
  return null
}

// Picture of the bookmark: 2 black and white discs
const ReversiIcon = () => (
  <svg width={15} height={15} viewBox="0 0 24 24" aria-hidden>
    <circle cx="8.5" cy="12" r="6.5" fill="currentColor" />
    <circle cx="15.5" cy="12" r="6.5" fill="none" stroke="currentColor" strokeWidth={1.8} />
  </svg>
)
