// The reversi views: the card on the board, the footer, putting a disc, the bookmark, and the settings of a paired host changed for a game. When the host refuses the start or the acceptance of the game, the host keeps the settings as they were
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import {
  BUILTIN_CONTROL_CENTER,
  BUILTIN_UI,
  createMatomezu,
  DEFAULT_LAYOUT,
  MatomezuProvider,
  placeAdded,
  WindowRoot,
} from "matomezu/testing"
import { initialBoard } from "../../reversi/game/rules"
import MINIGAMES_UI from "../../ui"

const HEIGHT = window.innerHeight
const setHeight = (height: number) =>
  (window as unknown as { happyDOM: { setViewport(to: { height: number }): void } }).happyDOM.setViewport({ height })

afterEach(() => {
  cleanup()
  setHeight(HEIGHT)
})

const PEER = "b".repeat(64)
const PAIRED_HOST = "@matomezu/network:paired-host"
const GAME = "@umaxyon/minigames:reversi-game"
const START = "@umaxyon/minigames:reversi-start"
const ACCEPT = "@umaxyon/minigames:reversi-accept"
const PAYLOADS_SET = "@matomezu/network:paired-host-receiver-payloads-set"

type Records = Record<string, Record<string, Record<string, unknown>>>
type Bulk = readonly { action: string }[]

// A window on a host that refuses every bulk refuses picks. records tells what the host keeps; a refused bulk is taken back in the window
function open(refuses: (bulk: Bulk) => boolean) {
  const sent: string[][] = []
  let kept: Records = {}
  const m = createMatomezu({
    plugins: BUILTIN_UI,
    added: [MINIGAMES_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "en",
    assetsHost: { url: (id: string) => `data:image/png;base64,${id}` } as never,
    observe: async (bulk: Bulk) => {
      sent.push(bulk.map(d => d.action))
      const { pages, folders, settings, records } = m.state.getState()
      if (!refuses(bulk)) {
        kept = records as Records
        return { ok: true as const }
      }
      act(() =>
        m.receive({ pages: Object.values(pages), folders: Object.values(folders), settings, records: kept }, []),
      )
      return { ok: false as const, reason: "refused" }
    },
  })
  render(
    <MatomezuProvider instance={m} layout={placeAdded(DEFAULT_LAYOUT, m.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const perform = m.actions.perform as (id: string, args: object, on?: object) => { ok: boolean }
  const settle = () => act(() => new Promise<void>(done => setTimeout(done, 20)))
  const pair = async (names: readonly string[] = []) => {
    act(() => {
      perform("@matomezu/network:paired-host-add", { hostId: PEER, name: "win", userName: "taro", addr: "" })
      m.setHostPeers({
        paired: [
          {
            hostId: PEER,
            label: "taro@win BBBB",
            userLabel: "taro",
            state: "connected",
            workrooms: names.map(name => ({ name, activity: "idle" as const, alive: "alive" as const })),
            acceptsPluginMessages: true,
            enabledPlugins: [{ id: "@umaxyon/minigames", version: "0.1.0" }],
          },
        ],
        found: [],
        requests: [],
      })
    })
    await settle()
  }
  // A game with the paired host is there (the host puts it, so the window only receives it)
  const put = async (game: Record<string, unknown>) => {
    const { pages, folders, settings, records } = m.state.getState()
    const whole = {
      id: "g1",
      players: [{ kind: "user" }, { kind: "user", hostId: PEER }],
      board: initialBoard(),
      turn: 1,
      moves: [],
      startedAt: "2026-12-26T00:00:00.000Z",
      peer: { hostId: PEER, game: "g2" },
      ...game,
    }
    kept = { ...(records as Records), [GAME]: { ...(records as Records)[GAME], [whole.id]: whole } }
    act(() => m.receive({ pages: Object.values(pages), folders: Object.values(folders), settings, records: kept }, []))
    await settle()
  }
  const payloads = () => Object.values(kept[PAIRED_HOST] ?? {}).map(h => h.receiverPayloads)
  const games = () => Object.values(kept[GAME] ?? {})
  return { m, sent, perform, pair, put, settle, payloads, games }
}
type Opened = ReturnType<typeof open>

const press = (name: string) =>
  act(async () => {
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }))
  })

const openDialog = ({ m }: Opened, id: string, args: object) =>
  act(() => m.actions.openDialog(m.state.getState().window.screens[0]?.id ?? "", id as never, args as never))

// Choose the user of the paired host as 2P in the start dialog, and start
async function startWithPeer(w: Opened) {
  openDialog(w, START, {})
  fireEvent.click(screen.getAllByText("taro").at(-1) as HTMLElement)
  await press("Change and start")
  await w.settle()
}

test("a game that goes on with a paired host stays on the board when a newer game is there, and Start cannot be pressed until it ends", async () => {
  const w = open(() => false)
  await w.pair()
  await w.put({ status: "playing", turn: 2 })
  await w.put({
    id: "g3",
    status: "playing",
    players: [{ kind: "user" }, { kind: "user" }],
    peer: undefined,
    startedAt: "2026-12-26T01:00:00.000Z",
  })
  await openBoard(w)
  expect(screen.queryAllByText("taro's turn")).not.toEqual([])
  const start = () => screen.getByRole("button", { name: "Start" }) as HTMLButtonElement
  expect(start().disabled).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "End" }))
  await w.settle()
  expect(w.games().find(g => g.id === "g1")).toMatchObject({ status: "ended" })
  expect(screen.queryAllByText("taro's turn")).toEqual([])
  expect(start().disabled).toBe(false)
})

test("the user of a host that is no longer paired does not get the avatar of the user here", async () => {
  const w = open(() => false)
  await w.pair()
  act(() => {
    w.perform("@matomezu/base:settings-set", { values: { "@matomezu/base:avatar": "a".repeat(64) } })
  })
  await w.put({ status: "playing", turn: 2, players: [{ kind: "user" }, { kind: "user", hostId: "c".repeat(64) }] })
  await openBoard(w)
  const drawn = (side: number) => document.querySelector(`[data-side="${side}"] img`)
  expect(drawn(1)).not.toBeNull()
  expect(drawn(2)).toBeNull()
})

test("starting a game with a paired host changes its settings and starts the game", async () => {
  const w = open(() => false)
  await w.pair()
  await startWithPeer(w)
  expect(w.payloads()).toEqual(["accepted"])
  expect(w.games()).toMatchObject([
    { status: "awaiting-peer", changed: { from: { receiverPayloads: "not-accepted" } } },
  ])
})

test("an AI of a paired host is named with half-width brackets in English", async () => {
  const w = open(() => false)
  await w.pair(["wren"])
  openDialog(w, START, {})
  expect(screen.getAllByText("wren (AI)").length).toBeGreaterThan(0)
  cleanup()
  const g = open(() => false)
  await g.pair()
  await g.put({ status: "awaiting-user", players: [{ kind: "user" }, { kind: "ai", workroom: "wren", hostId: PEER }] })
  openDialog(g, ACCEPT, { game: "g1" })
  expect(screen.getByRole("dialog").textContent).toContain("wren (taro)")
})

test("when the host refuses the start of the game, it keeps the settings as they were", async () => {
  const w = open(bulk => bulk.some(d => d.action === START))
  await w.pair()
  await startWithPeer(w)
  expect(w.sent.flat()).toContain(START)
  expect(w.games()).toEqual([])
  expect(w.payloads()).toEqual(["not-accepted"])
})

test("accepting a game of a paired host changes its settings and starts playing", async () => {
  const w = open(() => false)
  await w.pair()
  await w.put({ status: "awaiting-user" })
  openDialog(w, ACCEPT, { game: "g1" })
  await press("Change and accept")
  await w.settle()
  expect(w.payloads()).toEqual(["accepted"])
  expect(w.games()).toMatchObject([{ status: "playing", changed: { from: { receiverPayloads: "not-accepted" } } }])
})

test("when the host refuses the acceptance of the game, it keeps the settings as they were", async () => {
  const w = open(bulk => bulk.some(d => d.action === ACCEPT))
  await w.pair()
  await w.put({ status: "awaiting-user" })
  openDialog(w, ACCEPT, { game: "g1" })
  await press("Change and accept")
  await w.settle()
  expect(w.sent.flat()).toContain(ACCEPT)
  expect(w.games()).toMatchObject([{ status: "awaiting-user" }])
  expect(w.payloads()).toEqual(["not-accepted"])
})

// A game that ended while its settings are still changed
async function endGame(w: Opened, before = () => {}) {
  await w.pair()
  const pairedHost = Object.keys(w.m.state.getState().records[PAIRED_HOST] ?? {})[0] ?? ""
  act(() => {
    w.perform(PAYLOADS_SET, { receiverPayloads: "accepted" }, { record: pairedHost })
  })
  await w.settle()
  before()
  w.sent.length = 0
  const changed = { pairedHost, from: { receiverPayloads: "not-accepted" }, to: { receiverPayloads: "accepted" } }
  await w.put({ status: "ended", endReason: "ended", changed })
  return changed
}

test("the settings changed for an ended game are put back, and the game keeps that it was done", async () => {
  const w = open(() => false)
  await endGame(w)
  expect(w.payloads()).toEqual(["not-accepted"])
  expect(w.games()).toMatchObject([{ restored: true }])
})

test("when the host refuses to put the settings back, the game does not keep that it was done, and the window does not ask again and again", async () => {
  let refusing = false
  const w = open(bulk => refusing && bulk.some(d => d.action === PAYLOADS_SET))
  await endGame(w, () => {
    refusing = true
  })
  await w.settle()
  expect(w.payloads()).toEqual(["accepted"])
  expect(w.games()[0]?.restored).toBeUndefined()
  expect(w.sent.length).toBe(1)
})

test("a game that goes on after the host refused to put its settings back has them put back when it ends again", async () => {
  let refusing = false
  const w = open(bulk => refusing && bulk.some(d => d.action === PAYLOADS_SET))
  const changed = await endGame(w, () => {
    refusing = true
  })
  refusing = false
  await w.put({ status: "playing", changed })
  expect(w.payloads()).toEqual(["accepted"])
  await w.put({ status: "ended", endReason: "ended", changed })
  expect(w.payloads()).toEqual(["not-accepted"])
  expect(w.games()).toMatchObject([{ restored: true }])
})

test("a game whose settings the host refused to put back hands them over to the next game with the same host", async () => {
  let refusing = false
  const w = open(bulk => refusing && bulk.some(d => d.action === PAYLOADS_SET))
  const changed = await endGame(w, () => {
    refusing = true
  })
  await w.put({ id: "g3", status: "playing", changed })
  expect(w.payloads()).toEqual(["accepted"])
  expect(w.games().find(g => g.id === "g1")).toMatchObject({ restored: true })
  expect(w.games().find(g => g.id === "g3")?.restored).toBeUndefined()
})

// The bookmark of a game that needs a card is there only while no screen shows the reversi board
const CENTER = "@matomezu/control-center:screen"
const bookmark = () => screen.queryByRole("button", { name: "Reversi" })

// Two control centers in rows, both showing the reversi board
async function openTwoCenters(w: Opened) {
  const { actions, state } = w.m
  act(() => setHeight(1200)) // tall enough to show two rows
  act(() => actions.openScreen(CENTER, {}))
  const ids = state
    .getState()
    .window.screens.filter(s => s.def === CENTER)
    .map(s => s.id)
  expect(ids).toHaveLength(2)
  act(() => actions.setScreenArrangement("@matomezu/base:split-rows", { screens: ids }))
  const show = (at: number, area: string) =>
    act(() => {
      actions.makeScreenCurrent(ids[at] ?? "")
      w.m.setPluginStateById("@matomezu/control-center:content-area", area, { screenDef: CENTER })
    })
  show(0, "@umaxyon/minigames:minigames-area")
  show(1, "@umaxyon/minigames:minigames-area")
  await w.settle()
  expect(state.getState().window.arrangementValue).not.toMatchObject({ fits: "current" }) // both rows are shown
  return { show }
}

test("the bookmark stays away while one of two screens still shows the board, and comes when none does", async () => {
  const w = open(() => false)
  await w.pair()
  await w.put({ status: "awaiting-peer", waitUntil: "2026-12-26T00:00:01.000Z" })
  expect(bookmark()).not.toBeNull()
  const { show } = await openTwoCenters(w)
  expect(bookmark()).toBeNull()
  show(1, "@matomezu/control-center:projects-area")
  await w.settle()
  expect(bookmark()).toBeNull()
  show(0, "@matomezu/control-center:projects-area")
  await w.settle()
  expect(bookmark()).not.toBeNull()
})

// Show the reversi board in the control center of the window
async function openBoard(w: Opened) {
  act(() =>
    w.m.setPluginStateById("@matomezu/control-center:content-area", "@umaxyon/minigames:minigames-area", {
      screenDef: CENTER,
    }),
  )
  await w.settle()
}

const PASSED = "2026-12-26T00:00:01.000Z"
test.each([
  {
    game: { status: "over", board: "1".repeat(64) },
    texts: ["You win", "Game over"],
    buttons: ["Again", "Choose players", "Quit"],
  },
  {
    game: { status: "ended", endReason: "declined" },
    texts: ["Ended", "Declined", "Game over"],
    buttons: ["Choose players"],
  },
  {
    game: { status: "awaiting-peer", waitUntil: PASSED },
    texts: ["No response. Wait?", "Waiting for taro to answer"],
    buttons: ["Yes", "No", "Cancel"],
  },
  { game: { status: "awaiting-user" }, texts: ["A game came from taro"], buttons: ["Look", "Start", "End"] },
  {
    game: { status: "stopped", turn: 2 },
    texts: ["Stopped: the letter to taro did not arrive"],
    buttons: ["Resume", "Start", "End"],
  },
])(
  "the card on the board and the footer tell the state of the game: $game.status",
  async ({ game, texts, buttons }) => {
    const w = open(() => false)
    await w.pair()
    await w.put(game)
    await openBoard(w)
    for (const text of texts) expect(screen.queryAllByText(text)).not.toEqual([])
    for (const name of buttons) expect(screen.queryAllByRole("button", { name })).not.toEqual([])
  },
)

test("pressing a cell of the board on the user's turn puts a disc there", async () => {
  const w = open(() => false)
  await w.put({ status: "playing", players: [{ kind: "user" }, { kind: "user" }], peer: undefined })
  await openBoard(w)
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "d3" }))
  })
  expect(w.games()).toMatchObject([{ turn: 2, last: { x: 3, y: 2 } }])
})
