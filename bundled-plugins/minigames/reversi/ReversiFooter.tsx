// The footer frame of the game pack screen

import { ActionButton, EmojiText, Panel, Tip, useActions, useMessages } from "matomezu/ui"
import { kit } from "../kit"
import { ACCEPT_DIALOG, GAME_END, GAME_RESUME, type Game, goesOnWithPeer, playerOn, START_DIALOG } from "."
import { peerPlayer } from "./game/choices"
import { counts, type Side } from "./game/rules"
import { useLooks } from "./look"
import { StoneView } from "./StoneView"
import styles from "./ui.module.css"
import { useCurrentGame } from "./use-game"

// One side of the footer: disc, name, first or second, current disc count (while playing, the side not on turn is faded)
function PlayerSideView({ game, side }: { game: Game; side: Side }) {
  const t = useMessages(kit)
  const look = useLooks()(playerOn(game, side))
  return (
    <div className={styles.side} data-side={side} data-waiting={game.status === "playing" && game.turn !== side}>
      <div className={styles.who}>
        <span className={styles.name}>
          <EmojiText text={look.name} />
        </span>
        <span className={styles.order}>{side === 1 ? t("First (1P)") : t("Second (2P)")}</span>
      </div>
      <StoneView side={side} look={look} size={32} />
      <span className={styles.count}>{counts(game.board)[side]}</span>
    </div>
  )
}

// The contents of the footer frame: before a game, "Start" and "End". During a game, the turn at the top center (when stopped, a card and "Resume"), and under it the center split vertically into 1P VS 2P
export function ReversiFooterView() {
  const t = useMessages(kit)
  const { perform, openDialog } = useActions()
  const game = useCurrentGame()
  const lookOf = useLooks()
  const start = (disabled: boolean) => (
    <ActionButton primary disabled={disabled} onClick={() => openDialog(START_DIALOG.id, { players: game?.players })}>
      {t("Start")}
    </ActionButton>
  )
  const buttons = (
    <div className={styles.buttons}>
      {game && goesOnWithPeer(game) ? (
        <Tip text={t("Available when this game ends")} side="above">
          {start(true)}
        </Tip>
      ) : (
        start(false)
      )}
      <ActionButton disabled={!game} onClick={() => game && perform(GAME_END.id, {}, { record: game.id })}>
        {t("End")}
      </ActionButton>
    </div>
  )
  if (!game)
    return (
      <Panel className={styles.footer} data-idle>
        {buttons}
      </Panel>
    )
  const onTurn = lookOf(playerOn(game, game.turn))
  const peerName = lookOf(peerPlayer(game)).name
  const head =
    game.status === "awaiting-peer" ? (
      <EmojiText text={t("Waiting for {name} to answer", { name: peerName })} />
    ) : game.status === "awaiting-user" ? (
      <span className={styles.stopped}>
        <span className={styles.stoppedText}>
          <EmojiText text={t("A game came from {name}", { name: peerName })} />
        </span>
        <ActionButton primary onClick={() => openDialog(ACCEPT_DIALOG.id, { game: game.id })}>
          {t("Look")}
        </ActionButton>
      </span>
    ) : game.status === "ended" ? (
      t("Game over")
    ) : game.status === "stopped" ? (
      <span className={styles.stopped}>
        <span className={styles.stoppedText}>
          <EmojiText text={t("Stopped: the letter to {name} did not arrive", { name: onTurn.name })} />
        </span>
        <ActionButton primary onClick={() => perform(GAME_RESUME.id, {}, { record: game.id })}>
          {t("Resume")}
        </ActionButton>
      </span>
    ) : game.status === "over" ? (
      t("Game over")
    ) : onTurn.nameless ? (
      t("Your turn")
    ) : (
      <EmojiText text={t("{name}'s turn", { name: onTurn.name })} />
    )
  // While waiting to accept, only [Cancel] (the cancellation reaches the other side too)
  const end =
    game.status === "awaiting-peer" ? (
      <ActionButton onClick={() => perform(GAME_END.id, {}, { record: game.id })}>{t("Cancel")}</ActionButton>
    ) : (
      buttons
    )
  return (
    <Panel className={styles.footer}>
      <div className={styles.head}>
        <span />
        <span className={styles.turn}>{head}</span>
        <span className={styles.end}>{end}</span>
      </div>
      <div className={styles.sides}>
        <PlayerSideView game={game} side={1} />
        <span className={styles.vs}>{t("VS")}</span>
        <PlayerSideView game={game} side={2} />
      </div>
    </Panel>
  )
}
