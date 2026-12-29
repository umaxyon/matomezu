import { ActionButton, Dialog, type DialogProps, EmojiText, useActions, useMessages, useRecords } from "matomezu/ui"
import { kit } from "../kit"
import { GAME, GAME_ACCEPT, GAME_DECLINE, type Game } from "."
import { neededSettings } from "./game/choices"
import { useLooks } from "./look"
import { settingSteps, useSettingsBase } from "./paired-host"
import { SettingsRowsView } from "./SettingsRows"
import { useShowReversi } from "./show-reversi"
import styles from "./ui.module.css"

// Dialog to accept or refuse a game that arrived from the paired host: the players and the rows of missing settings. When accepted, go to the board (the reversi screen of the control center)
export function AcceptDialogView({ args, onClose }: DialogProps<{ game: string }>) {
  const t = useMessages(kit)
  const { perform, runBulk } = useActions()
  const lookOf = useLooks()
  const settings = useSettingsBase()
  const showReversi = useShowReversi()
  const game = (useRecords(GAME.id, { where: [] }) as readonly Game[]).find(g => g.id === args.game)
  if (game?.status !== "awaiting-user") {
    return (
      <Dialog title={t("A game from another host")} width={420} onClose={onClose}>
        <span>{t("This game is no longer waiting")}</span>
        <div className={styles.dialogButtons}>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
        </div>
      </Dialog>
    )
  }
  const changed = neededSettings(game.players, settings)
  const from = lookOf(game.players.find(p => p.hostId !== undefined) ?? game.players[0]).name
  // Switch to the board inside the pressed handler (so the browser history gets one entry)
  const accept = () => {
    onClose()
    showReversi()
    runBulk([
      ...(changed ? settingSteps(changed.pairedHost, changed.to) : []),
      { action: GAME_ACCEPT.id, args: { changed }, on: { record: game.id }, fill: [] },
    ])
  }
  return (
    <Dialog title={t("A game came")} width={420} onClose={onClose}>
      <div className={styles.settings}>
        <span>
          {t("First (1P)")}: <EmojiText text={lookOf(game.players[0]).name} />
        </span>
        <span>
          {t("Second (2P)")}: <EmojiText text={lookOf(game.players[1]).name} />
        </span>
      </div>
      <SettingsRowsView changed={changed} host={from} />
      <div className={styles.dialogButtons}>
        <ActionButton primary onClick={accept}>
          {changed ? t("Change and accept") : t("Accept")}
        </ActionButton>
        <ActionButton
          onClick={() => {
            perform(GAME_DECLINE.id, {}, { record: game.id })
            onClose()
          }}
        >
          {t("Decline")}
        </ActionButton>
      </div>
    </Dialog>
  )
}
