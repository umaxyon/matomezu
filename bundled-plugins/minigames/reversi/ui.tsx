// reversi の見た目: コントロールセンターのコンテンツエリアの画面（スロット content-areas）と、そのフッタフレームの中身（スロット footer-frames）、
// 選手を選ぶ開始のダイアログ。画面のメインフレームに盤を描き、終局したら盤の中央に勝ちの札を出す。フッタは、対局の前は「開始」「終了」、
// 対局中は中央で縦に分けて 1P と 2P（名前・先手と後手・今の枚数）と、中央上に今の手番を出す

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

// いちばん新しく始めた対局（開始は、これを打ち直す。ほかの対局は残さない）
function useLatestGame(): Game | undefined {
  const games = useRecords(GAME.id, { where: [], order: { key: "startedAt", dir: "desc" }, limit: 1 })
  return games[0] as Game | undefined
}

// 画面に出す対局: いちばん新しい対局（やめた物なら出さない。相手のホストとの対局は、終わったわけを札で出すので出す）
function useCurrentGame(): Game | undefined {
  const g = useLatestGame()
  return g && (g.status !== "ended" || (g.peer !== undefined && endedByOther(g.endReason))) ? g : undefined
}

// ペアリングしたホストの様子（常駐がまだ知らせていなければ空）
function usePeers(): readonly PeerLook[] {
  const peers = useHostPeers()
  return useMemo(() => (peers === NO_HOST_PEERS ? [] : (peers.paired as readonly PeerLook[])), [peers])
}

const PAIRED_HOST = "@matomezu/network:paired-host"
// ペアリングしたホストの設定（network のレコード）
const usePairedHostSettings = () => useRecords(PAIRED_HOST, { where: [] }) as unknown as readonly PairedHostSettings[]

// 行ったアクションが通ったか（ホストで行う物は、ホストが確かめるのを待つ）
type Done = { ok: boolean; confirmed?: Promise<{ ok: boolean }> }
const settled = async (r: Done): Promise<boolean> => (r.ok && r.confirmed ? (await r.confirmed).ok : r.ok)

// ペアリングしたホストの設定を、利用者の操作として変える（変える項目だけ。どれもホストが受けたら true）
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

// 対局の要る設定を決める元: 今の設定に、終わったがまだ戻していない対局の戻しを当てた物（戻す役は次の対局が引き継ぐ）
function useSettingsBase(): readonly PairedHostSettings[] {
  const settings = usePairedHostSettings()
  const games = useRecords(GAME.id, { where: [] }) as readonly Game[]
  const pending = games.flatMap(g => (g.changed && !g.restored && !isActive(g.status) ? [g.changed] : []))
  return settingsAfterRestore(settings, pending)
}

// リバーシの画面が今見えているか（盤のメインフレームが、コンテンツエリアに出ていて見えている間 true にする。しおりはこれが false の時だけ出す）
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

// 時刻 until（ISO）を過ぎたか。過ぎた時に描き直す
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

// コントロールセンターを前に出し、コンテンツエリアをリバーシの画面にする（押した処理の中で呼ぶ。ブラウザの履歴は 1 つ）
function useShowReversi(): () => void {
  const setById = useSetPluginStateById()
  const showCenter = useShowControlCenter()
  return () => {
    setById("@matomezu/control-center:content-area", kit.name("reversi-area"), {
      screenDef: "@matomezu/control-center:screen",
    })
    showCenter()
  }
}

// 選手の見え方: 名前と、石の中央に描く鳥（AI のワークルームの鳥。利用者は鳥なし）
// 選手の見た目: 名前と、AI なら鳥、利用者ならアバター（無ければ人の絵）
type Look = {
  name: string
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
    if (p.kind === "user") return { name: user === NO_NAME ? t("you") : user, avatar }
    const room = rows.find(r => r.room.name === p.workroom)?.room
    return { name: p.workroom, bird: room ? { bird: room.bird, palette: room.palette } : undefined }
  }
}

// 石 1 つ: 黒（1P）か白（2P）の丸の中央に、その選手の鳥かアバター。last は最後に置いた石（黄の輪で囲む）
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

// 盤: 緑の 8×8。利用者の番なら、置ける所を押して置く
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

// 終わったわけ（相手のホストとの対局）の文言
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

// 盤の上の札（AreaModal に渡す中身）: 終局（鳥付きの「〇〇の勝ち」と、もう一度・選手を選ぶ・やめる）・相手のホストとの対局が終わった（わけと、変えた設定を戻したか）・反応が無い（待つか終える）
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
      message: look ? t("{name} wins", { name: look.name }) : t("Draw"),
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

// コンテンツエリアの画面のメインフレーム: 緑の盤（対局が無ければ案内）。札は盤の上に重ね、出している間は盤を押せない
function ReversiAreaView() {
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

// フッタの片側: 石・名前・先手か後手・今の枚数（打っている間、手番でない側は薄く）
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

// フッタフレームの中身: 対局の前は「開始」「終了」。対局中は中央上に手番（止まったら札と「続ける」）、その下を中央で縦に分けて 1P VS 2P
function ReversiFooterView() {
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
  const onTurn = lookOf(playerOn(game, game.turn)).name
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
          {t("Stopped: the letter to {name} did not arrive", { name: onTurn })}
        </span>
        <ActionButton primary onClick={() => perform(GAME_RESUME.id, {}, { record: game.id })}>
          {t("Resume")}
        </ActionButton>
      </span>
    ) : game.status === "over" ? (
      t("Game over")
    ) : (
      t("{name}'s turn", { name: onTurn })
    )
  // 受け待ちの間は［やめる］だけ（相手にも取り消しが届く）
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

// 選手の選択肢 1 つ（value は選んだ値、look は名前と鳥、mark は名前の右の印、disabled は選べない）と、ホストごとのまとまり
type Option = { value: string; look: Look; mark?: string; hint?: string; disabled?: boolean }
type Group = { heading: string; mark?: string; hint?: string; options: readonly Option[] }

// 印（「？」など）。訳があれば、指すと吹き出しで出す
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

// 選手を選ぶ縦の並び 1 つ（見出しと、ホストが 2 つ以上ならホストごとの見出しと、石の絵と名前の行）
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

// 対局のあいだ変える設定の行（無ければ何も描かない）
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

// 開始のダイアログ: 1P と 2P に、自分か、このホストのワークルームに入っている AI か、ペアリングしたホストの利用者か AI を選ぶ（前の選手を引き継ぐ）。
// 片方で相手のホストの者を選ぶと、もう片方はこのホストの者だけ。足りない設定があれば下に行を出し、ボタンを「変えて始める」にする
const USER_CHOICE = "user"
const choiceOf = (p: Player | undefined) =>
  !p ? USER_CHOICE : `${p.hostId ? `${p.hostId}/` : ""}${p.kind === "ai" ? `ai:${p.workroom}` : USER_CHOICE}`

function StartDialogView({ args, onClose }: DialogProps<{ players?: readonly [Player, Player] }>) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const rows = useWorkroomRows()
  const latest = useLatestGame()
  const lookOf = useLooks()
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
    // 両方とも相手のホストの者にはしない（片方はいつもこのホスト）
    if (playerOf(v).hostId !== undefined && playerOf(other).hostId !== undefined) setOther(USER_CHOICE)
  }
  const start = async () => {
    onClose()
    if (changed && !(await setSettings(changed.pairedHost, changed.to))) return
    const again = latest && !latest.peer && !players.some(p => p.hostId)
    const started = await settled(
      again
        ? perform(GAME_START.id, { players, changed }, { record: latest.id })
        : perform(GAME_START.id, { players, changed }),
    )
    // 始められなければ、変えた設定をすぐ戻す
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

// 相手のホストから届いた対局を受けるか断るダイアログ: 選手と、足りない設定の行。受けたら盤（コントロールセンターのリバーシの画面）へ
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
  // 盤へは押した処理の中で替える（ブラウザの履歴を 1 つに）。受けられなければ、変えた設定をすぐ戻す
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

// しおり: 相手のホストから届いた対局（押すと受けるダイアログ）と、盤の札が要る対局（反応が無い・止まった。押すとリバーシの画面）
function ReversiBookmarks() {
  const t = useMessages(kit)
  const open = useOpenDialogInRecentStage()
  const showReversi = useShowReversi()
  const games = useRecords(GAME.id, { where: [] }) as readonly Game[]
  const latest = useLatestGame()
  const passed = usePassed(latest?.waitUntil)
  const shown = useAreaShown()
  // 終わった札は、一度見たらしおりにしない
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

// 窓の根の見えない部品: 対局が届いたらマーキーを流し、終わった対局のために変えた設定を、利用者の操作として戻す（今の値が変えた値のままの項目だけ）
// 同じホストの設定を使う対局が続いていれば、戻さずに戻す役を渡す（restored だけ残す）。設定のレコードがまだ届いていなければ待つ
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

// 利用者パネルのボタンの絵: 白黒の石 2 つ
const ReversiIcon = () => (
  <svg width={15} height={15} viewBox="0 0 24 24" aria-hidden>
    <circle cx="8.5" cy="12" r="6.5" fill="currentColor" />
    <circle cx="15.5" cy="12" r="6.5" fill="none" stroke="currentColor" strokeWidth={1.8} />
  </svg>
)

export const REVERSI_FOOTER = defineWidget({
  id: kit.name("reversi-footer"),
  slots: ["@matomezu/control-center:footer-frames"],
  place: "@matomezu/control-center:footer-frames",
  view: ReversiFooterView,
})

export const REVERSI_AREA = defineWidget({
  id: kit.name("reversi-area"),
  slots: ["@matomezu/control-center:content-areas"],
  place: "@matomezu/control-center:content-areas",
  "@matomezu/control-center:content-area-tile": {
    title: kit.message("reversi"),
    icon: <ReversiIcon />,
    footer: REVERSI_FOOTER.id,
  },
  view: ReversiAreaView,
})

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

// リバーシの見た目（根の ui.tsx がほかのゲームと合わせて結ぶ）
export const REVERSI_UI = {
  widgets: [REVERSI_AREA, REVERSI_FOOTER, REVERSI_BOOKMARKS, REVERSI_WATCH],
  dialogViews: { [START_DIALOG.id]: StartDialogView, [ACCEPT_DIALOG.id]: AcceptDialogView },
}

declare module "matomezu/catalog" {
  interface WidgetTable {
    "@umaxyon/minigames:reversi-area": typeof REVERSI_AREA
    "@umaxyon/minigames:reversi-footer": typeof REVERSI_FOOTER
    "@umaxyon/minigames:reversi-bookmarks": typeof REVERSI_BOOKMARKS
    "@umaxyon/minigames:reversi-watch": typeof REVERSI_WATCH
  }
}
