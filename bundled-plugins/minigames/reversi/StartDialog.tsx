import { NO_OCCUPANT, NO_ON } from "matomezu"
import { ActionButton, Dialog, type DialogProps, useActions, useMessages, useWorkroomRows } from "matomezu/ui"
import { useState } from "react"
import { kit } from "../kit"
import { GAME_START, type Player } from "."
import { type HostRow, hostRows, hostsFor, neededSettings } from "./game/choices"
import { useLooks } from "./look"
import { type Group, PlayerChoicesView } from "./PlayerChoices"
import { settingSteps, usePeers, useSettingsBase } from "./paired-host"
import { SettingsRowsView } from "./SettingsRows"
import { useShowReversi } from "./show-reversi"
import styles from "./ui.module.css"
import { useLatestGame } from "./use-game"

// Start dialog: for 1P and 2P, choose oneself, an AI in a workroom of this host, or a user or AI of the paired host (the previous players are carried over).
// If one side chooses a player of the paired host, the other side is only a player of this host. If a setting is missing, a row is shown below and the button becomes "Change and start"
const USER_CHOICE = "user"

const choiceOf = (p: Player | undefined) =>
  !p ? USER_CHOICE : `${p.hostId ? `${p.hostId}/` : ""}${p.kind === "ai" ? `ai:${p.workroom}` : USER_CHOICE}`

export function StartDialogView({ args, onClose }: DialogProps<{ players?: readonly [Player, Player] }>) {
  const t = useMessages(kit)
  const { runBulk } = useActions()
  const rows = useWorkroomRows()
  const latest = useLatestGame()
  const lookOf = useLooks()
  const showReversi = useShowReversi()
  const hosts = hostRows(usePeers())
  const settings = useSettingsBase()
  const here: Player[] = [
    { kind: "user" },
    ...rows.flatMap(r => (r.participant === NO_OCCUPANT ? [] : [{ kind: "ai" as const, workroom: r.room.name }])),
  ]
  const every: Player[] = [...here, ...hosts.flatMap(h => h.players.map(p => p.player))]
  const playerOf = (v: string): Player => every.find(p => choiceOf(p) === v) ?? { kind: "user" }
  const known = (v: string) => (every.some(p => choiceOf(p) === v) ? v : USER_CHOICE)
  const [one, setOne] = useState(known(choiceOf(args.players?.[0])))
  const [two, setTwo] = useState(known(choiceOf(args.players?.[1])))
  const hereGroup: Group = {
    heading: t("This host"),
    options: here.map(p => ({ value: choiceOf(p), look: lookOf(p) })),
  }
  const hostGroup = (h: HostRow): Group => ({
    heading: h.label,
    mark: h.can === "not-allowed" ? "⊘ ?" : h.can === "unknown" ? `? ${t("unknown")}` : undefined,
    hint:
      h.can === "not-allowed"
        ? t("Ask {name} to allow plugin messages from this host in their settings", { name: h.label })
        : h.can === "unknown"
          ? t("The other host is of an older version: whether it has reversi is not known")
          : undefined,
    options: h.players.map(p => ({
      value: choiceOf(p.player),
      look:
        p.player.kind === "user" ? { ...lookOf(p.player), name: p.name } : { name: t("{name} (AI)", { name: p.name }) },
      mark: p.lapsed ? "zz" : undefined,
      disabled: p.lapsed || h.can === "not-allowed",
    })),
  })
  const groupsFor = (other: string): Group[] => [hereGroup, ...hostsFor(hosts, playerOf(other)).map(hostGroup)]
  const players: [Player, Player] = [playerOf(one), playerOf(two)]
  const changed = neededSettings(players, settings)
  const peer = hosts.find(h => players.some(p => p.hostId === h.hostId))
  const pick = (set: (v: string) => void, other: string, setOther: (v: string) => void) => (v: string) => {
    set(v)
    // Both cannot be players of the paired host (one side is always this host)
    if (playerOf(v).hostId !== undefined && playerOf(other).hostId !== undefined) setOther(USER_CHOICE)
  }
  const start = () => {
    onClose()
    const again = latest && !latest.peer && !players.some(p => p.hostId)
    const done = runBulk([
      ...(changed ? settingSteps(changed.pairedHost, changed.to) : []),
      { action: GAME_START.id, args: { players, changed }, on: again ? { record: latest.id } : NO_ON, fill: [] },
    ])
    // Show the game pack screen only when there is a game: with no game, it opens the dialog to choose a game
    if (done.ok) showReversi()
  }
  return (
    <Dialog title={t("Choose players")} width={480} onClose={onClose}>
      <div className={styles.choices}>
        <PlayerChoicesView
          label={t("First (1P)")}
          side={1}
          value={one}
          groups={groupsFor(two)}
          onChange={pick(setOne, two, setTwo)}
        />
        <PlayerChoicesView
          label={t("Second (2P)")}
          side={2}
          value={two}
          groups={groupsFor(one)}
          onChange={pick(setTwo, one, setOne)}
        />
      </div>
      <SettingsRowsView changed={changed} host={peer?.label ?? ""} />
      <div className={styles.dialogButtons}>
        <ActionButton primary onClick={start}>
          {changed ? t("Change and start") : t("Start")}
        </ActionButton>
        <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
      </div>
    </Dialog>
  )
}
