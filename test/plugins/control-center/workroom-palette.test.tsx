// 鳥の配色を変える口（参加者リストの鳥のボタンと、鳥の配色を変えるダイアログ）の、e2e が通らない分かれ目:。台帳に無い配色のときの見せ方
// 空室とビジターの窓には鳥のボタンが無い、キャンセルでは書かない、ワークルームが消えたらダイアログを閉じる
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { VISITOR } from "../../../web/src/core/actor"
import { PARTICIPANT, type Participant, WORKROOM, type Workroom } from "../../../web/src/plugins/base/participant"
import { CONTROL_CENTER } from "../../../web/src/plugins/control-center"
import { ParticipantListView } from "../../../web/src/plugins/control-center/participants/ParticipantListView"
import { WorkroomPaletteDialog } from "../../../web/src/plugins/control-center/workroom/WorkroomPaletteDialog"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { DialogViewScope } from "../../../web/src/ui/dialog-view-scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(cleanup)

const room = (id: string, name: string): Workroom => ({
  id,
  name,
  bird: "@matomezu/base:bird-kind-inko",
  createdAt: "t",
})
const person = (id: string, workroom: string): Participant => ({
  id,
  state: "joined",
  ai: "claude",
  model: "opus-5",
  env: "wsl-linux",
  sessionName: "",
  link: `l-${id}`,
  workroom,
  requestedAt: "t",
  joinedAt: "t",
})

// ワークルーム「あいう」（参加者がいる）と「かきく」（空室）のある画面
function setup(visitor = false) {
  const store = createMatomezu({
    controlCenter: CONTROL_CENTER.id,
    books: [],
    lang: "ja",
    plugins: BUILTIN_UI,
    ...(visitor ? { actor: VISITOR } : {}),
  })
  act(() =>
    store.receive(
      {
        pages: [],
        folders: [],
        settings: {},
        records: {
          [WORKROOM.id]: { r1: room("r1", "あいう"), r2: room("r2", "かきく") },
          [PARTICIPANT.id]: { p1: person("p1", "r1") },
        },
      },
      [],
    ),
  )
  return store
}

const birdButton = (name: string) => screen.queryByRole("button", { name: `${name} の鳥の配色を変える`, hidden: true })
const roomOf = (store: ReturnType<typeof setup>, id: string) =>
  store.state.getState().records[WORKROOM.id]?.[id] as Workroom | undefined

test("参加者のいるワークルームの鳥は押せるボタンで、空室（点線の丸）にはボタンが無い", () => {
  const store = setup()
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <ParticipantListView peopleHidden={false} />
    </MatomezuProvider>,
  )
  expect((birdButton("あいう") as HTMLButtonElement | null)?.disabled).toBe(false)
  expect(birdButton("かきく")).toBeNull()
})

test("ビジターの窓では行の様子が分からず鳥を描かないので、鳥の配色を変えるボタンも無い", () => {
  const store = setup(true)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <ParticipantListView peopleHidden={false} />
    </MatomezuProvider>,
  )
  expect(birdButton("あいう")).toBeNull()
})

function renderDialog(store: ReturnType<typeof setup>, onClose: () => void) {
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <DialogViewScope>
        <WorkroomPaletteDialog args={{ workroom: "r1" }} onClose={onClose} />
      </DialogViewScope>
    </MatomezuProvider>,
  )
}

test("ダイアログで配色を選んでもキャンセルなら書かずに閉じる", () => {
  const store = setup()
  let closed = 0
  renderDialog(store, () => closed++)
  fireEvent.click(screen.getByRole("radio", { name: "ラムネ", hidden: true }))
  expect(screen.getByText("ラムネ")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "キャンセル", hidden: true }))
  expect(closed).toBe(1)
  expect(roomOf(store, "r1")).toEqual(room("r1", "あいう"))
})

test("ワークルームが消えたら、ダイアログはすぐ閉じる", () => {
  const store = setup()
  let closed = 0
  renderDialog(store, () => closed++)
  expect(closed).toBe(0)
  act(() =>
    store.receive({ pages: [], folders: [], settings: {}, records: { [WORKROOM.id]: {}, [PARTICIPANT.id]: {} } }, []),
  )
  expect(closed).toBe(1)
})

test("機能台帳に無い配色（足したプラグインを外した）のワークルームでは、どの見本も選ばれず、名前の所に「知らない配色」と値の id が出る", () => {
  const store = setup()
  const gone = "@someone/gone:bird-palette-x"
  act(() =>
    store.receive(
      {
        pages: [],
        folders: [],
        settings: {},
        records: {
          [WORKROOM.id]: { r1: { ...room("r1", "あいう"), palette: gone } },
          [PARTICIPANT.id]: { p1: person("p1", "r1") },
        },
      },
      [],
    ),
  )
  renderDialog(store, () => {})
  expect(screen.getByText(`知らない配色 ${gone}`)).toBeTruthy()
  expect(screen.getAllByRole("radio", { hidden: true }).some(r => (r as HTMLInputElement).checked)).toBe(false)
})
