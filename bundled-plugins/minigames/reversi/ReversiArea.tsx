// The main frame of the game pack screen: the board, and the card laid over it

import { ActionButton, AreaModal, Panel, useActions, useMessages } from "matomezu/ui"
import type { ReactNode } from "react"
import { kit } from "../kit"
import { GAME_END, GAME_PLACE, GAME_START, GAME_WAIT, type Game, playerOn, START_DIALOG, usersTurn } from "."
import { isSilent } from "./game/choices"
import { legalMoves, SIZE, winnerOf } from "./game/rules"
import { useLooks } from "./look"
import { StoneView } from "./StoneView"
import { useTellShown } from "./show-reversi"
import styles from "./ui.module.css"
import { useCurrentGame, usePassed } from "./use-game"

// Board: green 8×8. On the user's turn, press a place it can be put
function BoardView({ game }: { game: Game }) {
  const { perform } = useActions()
  const lookOf = useLooks()
  const looks = [lookOf(game.players[0]), lookOf(game.players[1])] as const
  const legal = new Set(usersTurn(game) ? legalMoves(game.board, game.turn).map(m => m.y * SIZE + m.x) : [])
  const cells: ReactNode[] = []
  for (let i = 0; i < SIZE * SIZE; i++) {
    const c = game.board[i]
    const x = i % SIZE
    const y = Math.floor(i / SIZE)
    const can = legal.has(i)
    cells.push(
      <button
        key={i}
        type="button"
        className={styles.cell}
        disabled={!can}
        aria-label={`${"abcdefgh"[x]}${y + 1}`}
        onClick={() => perform(GAME_PLACE.id, { x, y }, { record: game.id })}
      >
        {c === "1" || c === "2" ? (
          <StoneView
            side={c === "1" ? 1 : 2}
            look={looks[c === "1" ? 0 : 1]}
            size={34}
            last={game.last !== undefined && game.last.x === x && game.last.y === y}
          />
        ) : can ? (
          <span className={styles.hint} />
        ) : null}
      </button>,
    )
  }
  return <div className={styles.board}>{cells}</div>
}

// The text for why it ended (a game with the paired host)
const END_TEXT: Record<string, string> = {
  declined: "Declined",
  "no-response": "Ended: no response",
  "peer-ended": "The other host ended the game",
  "peer-cancelled": "Cancelled by the other host",
  busy: "The other host is playing another game",
  rules: "The other host has another version of reversi",
  "no-window": "The other host's screen is not open",
}

const endText = (reason: string) =>
  END_TEXT[reason] ?? (reason.includes("busy") ? END_TEXT.busy : "Did not reach the other host")

// The card on the board (the contents passed to AreaModal): game over ("X wins" with the bird, and play again, choose players, quit), a game with the paired host ended (the reason, and whether the changed settings were restored), no response (wait or end)
function useCard(
  game: Game | undefined,
  passed: boolean,
):
  | { shown: false }
  | { shown: true; message: string; content?: ReactNode; detail?: readonly string[]; actions: ReactNode } {
  const t = useMessages(kit)
  const { perform, openDialog } = useActions()
  const lookOf = useLooks()
  if (!game) return { shown: false }
  const choose = (primary: boolean) => (
    <ActionButton primary={primary} onClick={() => openDialog(START_DIALOG.id, { players: game.players })}>
      {t("Choose players")}
    </ActionButton>
  )
  if (game.status === "over") {
    const winner = winnerOf(game.board)
    const look = winner === "draw" ? undefined : lookOf(playerOn(game, winner))
    return {
      shown: true,
      message: !look ? t("Draw") : look.nameless ? t("You win") : t("{name} wins", { name: look.name }),
      content: look && winner !== "draw" && <StoneView side={winner} look={look} size={40} />,
      actions: (
        <>
          <ActionButton
            primary
            onClick={() =>
              game.peer
                ? openDialog(START_DIALOG.id, { players: game.players })
                : perform(GAME_START.id, { players: game.players }, { record: game.id })
            }
          >
            {t("Again")}
          </ActionButton>
          {choose(false)}
          <ActionButton onClick={() => perform(GAME_END.id, {}, { record: game.id })}>{t("Quit")}</ActionButton>
        </>
      ),
    }
  }
  if (game.status === "ended")
    return {
      shown: true,
      message: t("Ended"),
      detail: [
        t(endText(game.endReason ?? "") as never),
        ...(game.restored ? [t("The settings changed for the game were put back")] : []),
      ],
      actions: choose(true),
    }
  if (isSilent(game, passed))
    return {
      shown: true,
      message: t("No response. Wait?"),
      actions: (
        <>
          <ActionButton primary onClick={() => perform(GAME_WAIT.id, {}, { record: game.id })}>
            {t("Yes")}
          </ActionButton>
          <ActionButton onClick={() => perform(GAME_END.id, { reason: "no-response" }, { record: game.id })}>
            {t("No")}
          </ActionButton>
        </>
      ),
    }
  return { shown: false }
}

// The main frame of the content area screen: the green board (a guide if there is no game). The card is laid over the board, and the board cannot be pressed while it is shown
export function ReversiAreaView() {
  const t = useMessages(kit)
  const game = useCurrentGame()
  const passed = usePassed(game?.waitUntil)
  const card = useCard(game, passed)
  useTellShown()
  return (
    <Panel recess className={styles.frame}>
      <AreaModal {...card}>
        <div className={styles.area}>
          {game ? <BoardView game={game} /> : <span className={styles.empty}>{t("Press Start below to play")}</span>}
        </div>
      </AreaModal>
    </Panel>
  )
}
