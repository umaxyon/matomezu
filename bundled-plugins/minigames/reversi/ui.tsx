// reversi views: the contents of the main frame and the footer frame drawn on the game pack screen (pack/ui.tsx),
// and the start dialog that chooses the players. The main frame of the screen draws the board, and when the game is over it shows a winner card at the center of the board. Before a game the footer has "Start" and "End",
// and during a game it splits the center vertically into 1P and 2P (name, first or second, current disc count) with the current turn at the top center

import { NO_NAME, NO_OCCUPANT } from "matomezu"
import {
  ActionButton,
  AreaModal,
  AvatarView,
  BirdFaceView,
  type Bookmark,
  Dialog,
  type DialogProps,
  defineBookmarks,
  defineWidget,
  LETTER_ICON,
  NO_HOST_PEERS,
  NO_MARQUEE,
  Panel,
  type RowChoice,
  RowChoices,
  Tip,
  useActions,
  useArrivalMarquee,
  useAvatar,
  useContentAreaShown,
  useHostPeers,
  useMessages,
  useOpenDialogInRecentStage,
  usePairedHosts,
  useRecords,
  useSetPluginStateById,
  useShowBookmarks,
  useShowControlCenter,
  useUserName,
  useWorkroomRows,
} from "matomezu/ui"
import type { ReactNode } from "react"
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { kit } from "../kit"
import {
  ACCEPT_DIALOG,
  type Changed,
  GAME,
  GAME_ACCEPT,
  GAME_DECLINE,
  GAME_END,
  GAME_PLACE,
  GAME_RESTORED,
  GAME_RESUME,
  GAME_START,
  GAME_WAIT,
  type Game,
  isActive,
  type Player,
  playerOn,
  START_DIALOG,
  usersTurn,
} from "."
import {
  endedByOther,
  type HostRow,
  hostRows,
  hostsFor,
  isSilent,
  neededSettings,
  needsCard,
  type PairedHostSettings,
  type PeerLook,
  restorePlan,
  settingsAfterRestore,
} from "./game/choices"
import { isPast } from "./game/peer"
import { counts, legalMoves, SIZE, type Side, winnerOf } from "./game/rules"
import styles from "./ui.module.css"

// The most recently started game (Start plays this again; other games are not kept)
function useLatestGame(): Game | undefined {
  const games = useRecords(GAME.id, { where: [], order: { key: "startedAt", dir: "desc" }, limit: 1 })
  return games[0] as Game | undefined
}

// The game shown on the screen: the newest game (not shown if it quit; a game with the paired host is shown because the reason it ended is shown on a card)
export function useCurrentGame(): Game | undefined {
  const g = useLatestGame()
  return g && (g.status !== "ended" || (g.peer !== undefined && endedByOther(g.endReason))) ? g : undefined
}

// The state of the paired host (empty if the resident has not told it yet)
function usePeers(): readonly PeerLook[] {
  const peers = useHostPeers()
  return useMemo(() => (peers === NO_HOST_PEERS ? [] : (peers.paired as readonly PeerLook[])), [peers])
}

const PAIRED_HOST = "@matomezu/network:paired-host"
// The settings of the paired host (the record of network)
const usePairedHostSettings = () => useRecords(PAIRED_HOST, { where: [] }) as unknown as readonly PairedHostSettings[]

// Whether the performed action went through (for one done on the host, wait for the host to confirm)
type Done = { ok: boolean; confirmed?: Promise<{ ok: boolean }> }
const settled = async (r: Done): Promise<boolean> => (r.ok && r.confirmed ? (await r.confirmed).ok : r.ok)

// Change the settings of the paired host as the user's operation (only the items to change; true when the host accepted all of them)
function useSetHostSettings(): (pairedHost: string, values: Changed["from"]) => Promise<boolean> {
  const { perform } = useActions()
  const latest = useRef(perform)
  latest.current = perform
  return useMemo(
    () => async (pairedHost, values) => {
      const on = { record: pairedHost }
      const run = latest.current as (id: string, args: unknown, on: { record: string }) => Done
      const done = await Promise.all([
        values.receiverPayloads === undefined ||
          settled(
            run(
              "@matomezu/network:paired-host-receiver-payloads-set",
              { receiverPayloads: values.receiverPayloads },
              on,
            ),
          ),
        values.requests === undefined ||
          settled(run("@matomezu/network:paired-host-requests-set", { requests: values.requests }, on)),
        values.rallyLimit === undefined ||
          settled(run("@matomezu/network:paired-host-rally-limit-set", { rallyLimit: values.rallyLimit }, on)),
      ])
      return done.every(Boolean)
    },
    [],
  )
}

// The base for deciding the settings a game needs: the current settings with the restore of an ended but not yet restored game applied (the next game takes over the role of restoring)
function useSettingsBase(): readonly PairedHostSettings[] {
  const settings = usePairedHostSettings()
  const games = useRecords(GAME.id, { where: [] }) as readonly Game[]
  const pending = games.flatMap(g => (g.changed && !g.restored && !isActive(g.status) ? [g.changed] : []))
  return settingsAfterRestore(settings, pending)
}

// Whether the reversi screen is visible now (true while the board's main frame is shown in the content area and visible. The bookmark is shown only when this is false)
let areaShown = false
const listeners = new Set<() => void>()
const setAreaShown = (v: boolean) => {
  if (areaShown === v) return
  areaShown = v
  for (const l of listeners) l()
}
const useAreaShown = () =>
  useSyncExternalStore(
    l => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => areaShown,
  )
function useTellShown(): void {
  const shown = useContentAreaShown()
  useEffect(() => {
    setAreaShown(shown)
    return () => setAreaShown(false)
  }, [shown])
}

// Whether the time until (ISO) has passed. Redraw when it passes
function usePassed(until: string | undefined): boolean {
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

// Bring the control center to the front and make the content area the game pack screen (showing the reversi board) (the browser history gets one entry)
function useShowReversi(): () => void {
  const setById = useSetPluginStateById()
  const showCenter = useShowControlCenter()
  return () => {
    setById("@matomezu/control-center:content-area", kit.name("minigames-area"), {
      screenDef: "@matomezu/control-center:screen",
    })
    showCenter()
  }
}

// How a player looks: the name and the bird drawn at the center of the disc (the bird of the AI's workroom; none for a user)
// The look of a player: the name, and the bird for an AI or the avatar for a user (a person icon if none)
// nameless is true for the user of this window without a user name (name is then the word for oneself, which does not fit in a sentence)
type Look = {
  name: string
  nameless?: boolean
  bird?: { bird: Parameters<typeof BirdFaceView>[0]["bird"]; palette?: string }
  avatar?: Parameters<typeof AvatarView>[0]["asset"]
}
function useLooks(): (p: Player) => Look {
  const t = useMessages(kit)
  const rows = useWorkroomRows()
  const user = useUserName()
  const avatar = useAvatar()
  const peers = usePeers()
  const paired = usePairedHosts()
  return p => {
    if (p.hostId !== undefined) {
      const label = peers.find(x => x.hostId === p.hostId)?.userLabel ?? p.hostId.slice(0, 8)
      if (p.kind === "user") return { name: label, avatar: paired.find(h => h.hostId === p.hostId)?.avatar ?? avatar }
      return { name: `${p.workroom}（${label}）` }
    }
    if (p.kind === "user") return user === NO_NAME ? { name: t("you"), nameless: true, avatar } : { name: user, avatar }
    const room = rows.find(r => r.room.name === p.workroom)?.room
    return { name: p.workroom, bird: room ? { bird: room.bird, palette: room.palette } : undefined }
  }
}

// One disc: the player's bird or avatar at the center of a black (1P) or white (2P) circle. last is the last disc put (ringed in yellow)
function StoneView({ side, look, size, last = false }: { side: Side; look: Look; size: number; last?: boolean }) {
  return (
    <span className={styles.stone} data-side={side} data-last={last} style={{ width: size, height: size }}>
      {look.avatar !== undefined ? (
        <AvatarView asset={look.avatar} size={size * 0.6} />
      ) : (
        look.bird && <BirdFaceView bird={look.bird.bird} palette={look.bird.palette} size={size * 0.6} />
      )}
    </span>
  )
}

// Picture of the card for choosing the game: the real board's cells and discs drawn small in a fixed layout (4 in the middle of 4×4)
const PICTURE = ".....21..12....."
export function ReversiPictureView() {
  const cells: ReactNode[] = []
  for (let i = 0; i < 16; i++) {
    const c = PICTURE[i]
    cells.push(
      <span key={i} className={styles.cell}>
        {c === "1" || c === "2" ? <StoneView side={c === "1" ? 1 : 2} look={{ name: "" }} size={11} /> : null}
      </span>,
    )
  }
  return (
    <div className={styles.board} style={{ gridTemplateColumns: "repeat(4, 14px)", gridAutoRows: "14px" }} aria-hidden>
      {cells}
    </div>
  )
}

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

// One side of the footer: disc, name, first or second, current disc count (while playing, the side not on turn is faded)
function PlayerSideView({ game, side }: { game: Game; side: Side }) {
  const t = useMessages(kit)
  const look = useLooks()(playerOn(game, side))
  return (
    <div className={styles.side} data-side={side} data-waiting={game.status === "playing" && game.turn !== side}>
      <div className={styles.who}>
        <span className={styles.name}>{look.name}</span>
        <span className={styles.order}>{side === 1 ? t("First (1P)") : t("Second (2P)")}</span>
      </div>
      <StoneView side={side} look={look} size={32} />
      <span className={styles.count}>{counts(game.board)[side]}</span>
    </div>
  )
}

// The contents of the footer frame: before a game, "Start" and "End". During a game, the turn at the top center (when stopped, a card and "Continue"), and under it the center split vertically into 1P VS 2P
export function ReversiFooterView() {
  const t = useMessages(kit)
  const { perform, openDialog } = useActions()
  const game = useCurrentGame()
  const lookOf = useLooks()
  const buttons = (
    <div className={styles.buttons}>
      <ActionButton primary onClick={() => openDialog(START_DIALOG.id, { players: game?.players })}>
        {t("Start")}
      </ActionButton>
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
  const peerName = lookOf(game.players.find(p => p.hostId !== undefined) ?? game.players[0]).name
  const head =
    game.status === "awaiting-peer" ? (
      t("Waiting for {name} to answer", { name: peerName })
    ) : game.status === "awaiting-user" ? (
      <span className={styles.stopped}>
        <span className={styles.stoppedText}>{t("A game came from {name}", { name: peerName })}</span>
        <ActionButton primary onClick={() => openDialog(ACCEPT_DIALOG.id, { game: game.id })}>
          {t("Look")}
        </ActionButton>
      </span>
    ) : game.status === "ended" ? (
      t("Game over")
    ) : game.status === "stopped" ? (
      <span className={styles.stopped}>
        <span className={styles.stoppedText}>
          {t("Stopped: the letter to {name} did not arrive", { name: onTurn.name })}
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
      t("{name}'s turn", { name: onTurn.name })
    )
  // While waiting to accept, only [Quit] (the cancellation reaches the other side too)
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

// One choice of player (value is the chosen value, look is the name and bird, mark is the mark to the right of the name, disabled is not choosable), and the group for each host
type Option = { value: string; look: Look; mark?: string; hint?: string; disabled?: boolean }
type Group = { heading: string; mark?: string; hint?: string; options: readonly Option[] }

// The mark (such as "?"). If there is a reason, show it in a bubble when pointed at
function MarkView({ mark, hint }: { mark: string; hint?: string }) {
  const view = <span className={styles.mark}>{mark}</span>
  return hint ? (
    <Tip text={hint} align="start">
      {view}
    </Tip>
  ) : (
    view
  )
}

// One vertical list for choosing a player (the heading, the heading for each host if there are two or more hosts, and rows of a disc picture and a name)
function PlayerChoicesView({
  label,
  side,
  value,
  groups,
  onChange,
}: {
  label: string
  side: Side
  value: string
  groups: readonly Group[]
  onChange: (v: string) => void
}) {
  const rows = (options: readonly Option[]): RowChoice<string>[] =>
    options.map(o => ({
      value: o.value,
      label: o.look.name,
      icon: <StoneView side={side} look={o.look} size={22} />,
      aside: o.mark && <MarkView mark={o.mark} />,
      disabled: o.disabled,
    }))
  return (
    <div className={styles.choice}>
      <span className={styles.choiceLabel}>{label}</span>
      {groups.length > 1 ? (
        <RowChoices
          label={label}
          groups={groups.map(g => ({
            heading: g.heading,
            aside: g.mark && <MarkView mark={g.mark} hint={g.hint} />,
            options: rows(g.options),
          }))}
          value={value}
          onChange={onChange}
        />
      ) : (
        <RowChoices label={label} options={rows(groups[0]?.options ?? [])} value={value} onChange={onChange} />
      )}
    </div>
  )
}

// The rows of settings changed during the game (draw nothing if there are none)
function SettingsRowsView({ changed, host }: { changed: Changed | undefined; host: string }) {
  const t = useMessages(kit)
  if (!changed) return null
  return (
    <div className={styles.settings}>
      <span className={styles.choiceLabel}>{t("Settings changed during the game (put back when it ends)")}</span>
      {changed.to.receiverPayloads !== undefined && (
        <span>{t("Allow plugin messages from {name}", { name: host })}</span>
      )}
      {changed.to.requests !== undefined && (
        <span>{t("Take requests from {name} as your requests", { name: host })}</span>
      )}
      {changed.to.rallyLimit !== undefined && (
        <span>
          {t("AI rally limit {from} → {to}", {
            from: String(changed.from.rallyLimit),
            to: String(changed.to.rallyLimit),
          })}
        </span>
      )}
    </div>
  )
}

// Start dialog: for 1P and 2P, choose oneself, an AI in a workroom of this host, or a user or AI of the paired host (the previous players are carried over).
// If one side chooses a player of the paired host, the other side is only a player of this host. If a setting is missing, a row is shown below and the button becomes "Change and start"
const USER_CHOICE = "user"
const choiceOf = (p: Player | undefined) =>
  !p ? USER_CHOICE : `${p.hostId ? `${p.hostId}/` : ""}${p.kind === "ai" ? `ai:${p.workroom}` : USER_CHOICE}`

function StartDialogView({ args, onClose }: DialogProps<{ players?: readonly [Player, Player] }>) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const rows = useWorkroomRows()
  const latest = useLatestGame()
  const lookOf = useLooks()
  const showReversi = useShowReversi()
  const hosts = hostRows(usePeers())
  const settings = useSettingsBase()
  const setSettings = useSetHostSettings()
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
      look: p.player.kind === "user" ? { ...lookOf(p.player), name: p.name } : { name: `${p.name}（AI）` },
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
  const start = async () => {
    onClose()
    if (changed && !(await setSettings(changed.pairedHost, changed.to))) return
    const again = latest && !latest.peer && !players.some(p => p.hostId)
    const done = again
      ? perform(GAME_START.id, { players, changed }, { record: latest.id })
      : perform(GAME_START.id, { players, changed })
    // Show the game pack screen only when there is a game: with no game, it opens the dialog to choose a game
    if (done.ok) showReversi()
    const started = await settled(done)
    // If it cannot start, restore the changed settings at once
    if (!started && changed) await setSettings(changed.pairedHost, changed.from)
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

// Dialog to accept or refuse a game that arrived from the paired host: the players and the rows of missing settings. When accepted, go to the board (the reversi screen of the control center)
function AcceptDialogView({ args, onClose }: DialogProps<{ game: string }>) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const lookOf = useLooks()
  const settings = useSettingsBase()
  const setSettings = useSetHostSettings()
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
  // Switch to the board inside the pressed handler (so the browser history gets one entry). If it cannot be accepted, restore the changed settings at once
  const accept = async () => {
    onClose()
    showReversi()
    if (changed && !(await setSettings(changed.pairedHost, changed.to))) return
    const done = await settled(perform(GAME_ACCEPT.id, { changed }, { record: game.id }))
    if (!done && changed) await setSettings(changed.pairedHost, changed.from)
  }
  return (
    <Dialog title={t("A game came")} width={420} onClose={onClose}>
      <div className={styles.settings}>
        <span>
          {t("First (1P)")}: {lookOf(game.players[0]).name}
        </span>
        <span>
          {t("Second (2P)")}: {lookOf(game.players[1]).name}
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

// Bookmark: a game that arrived from the paired host (pressing it opens the accept dialog), and a game that needs a card on the board (no response or stopped; pressing it opens the reversi screen)
function ReversiBookmarks() {
  const t = useMessages(kit)
  const open = useOpenDialogInRecentStage()
  const showReversi = useShowReversi()
  const games = useRecords(GAME.id, { where: [] }) as readonly Game[]
  const latest = useLatestGame()
  const passed = usePassed(latest?.waitUntil)
  const shown = useAreaShown()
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

// The invisible part at the root of the window: when a game arrives, run the marquee; and restore, as the user's operation, the settings changed for an ended game (only the items whose current value is still the changed value).
// If a game that uses the same host's settings continues, do not restore but hand over the role of restoring (keep only restored). If the settings record has not arrived yet, wait
function ReversiWatch() {
  const { perform } = useActions()
  const lookOf = useLooks()
  const games = useRecords(GAME.id, { where: [] }) as readonly Game[]
  const settings = usePairedHostSettings()
  const setSettings = useSetHostSettings()
  const running = useRef(new Set<string>())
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
      if (!plan || plan.kind === "wait" || !changed || running.current.has(g.id)) continue
      const back = plan.kind === "restore" ? plan.back : {}
      running.current.add(g.id)
      void (async () => {
        const ok = Object.keys(back).length === 0 || (await setSettings(changed.pairedHost, back))
        if (ok) await settled(perform(GAME_RESTORED.id, {}, { record: g.id }))
        running.current.delete(g.id)
      })()
    }
  }, [games, settings, setSettings, perform])
  return null
}

// Picture of the bookmark: 2 black and white discs
const ReversiIcon = () => (
  <svg width={15} height={15} viewBox="0 0 24 24" aria-hidden>
    <circle cx="8.5" cy="12" r="6.5" fill="currentColor" />
    <circle cx="15.5" cy="12" r="6.5" fill="none" stroke="currentColor" strokeWidth={1.8} />
  </svg>
)

export const REVERSI_BOOKMARKS = defineBookmarks({
  id: kit.name("reversi-bookmarks"),
  place: true,
  view: ReversiBookmarks,
})

export const REVERSI_WATCH = defineWidget({
  id: kit.name("reversi-watch"),
  slots: ["root"],
  place: "root",
  view: ReversiWatch,
})

// Reversi views (the root ui.tsx joins them with the other games and ties them)
export const REVERSI_UI = {
  widgets: [REVERSI_BOOKMARKS, REVERSI_WATCH],
  dialogViews: { [START_DIALOG.id]: StartDialogView, [ACCEPT_DIALOG.id]: AcceptDialogView },
}

declare module "matomezu/catalog" {
  interface WidgetTable {
    "@umaxyon/minigames:reversi-bookmarks": typeof REVERSI_BOOKMARKS
    "@umaxyon/minigames:reversi-watch": typeof REVERSI_WATCH
  }
}
