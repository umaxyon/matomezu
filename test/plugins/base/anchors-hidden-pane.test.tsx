// 枠が描いたまま隠している中身（コントロールセンターのコンテンツエリアの後ろの画面など）の物は、アンカーの表に知らせない。
// 隠した中身も大きさを持って後ろに描かれているので、知らせると、そのレコードの伝言の吹き出しが見えている中身の上に立ってしまう
import { expect, test } from "bun:test"
import { render } from "@testing-library/react"
import type { ReactNode } from "react"
import { NO_STAGE } from "../../../web/src/core/stage"
import {
  AnchorsProvider,
  useAnchoredRecords,
  useAnchorRef,
  useScreenRegionRef,
} from "../../../web/src/plugins/base/stand/anchor-context"
import { anchorOf } from "../../../web/src/plugins/base/stand/anchor-find"
import { REGION_ATTR } from "../../../web/src/plugins/base/stand/anchor-table"
import { ControlCenterMaximizeScope, HiddenPaneScope } from "../../../web/src/plugins/base/window/maximize"

const TICKET = { subject: "@matomezu/taskboard:ticket", id: "t1" }

function Card() {
  const anchor = useAnchorRef()
  return (
    <div data-testid="card" ref={anchor(TICKET.id, TICKET)}>
      M-0001
    </div>
  )
}

let seen: readonly { subject: string; id: string }[] = []
function Records() {
  seen = useAnchoredRecords()
  return null
}

const Tree = ({ shown, children }: { shown: boolean; children?: ReactNode }) => (
  <AnchorsProvider place={{ stage: NO_STAGE, screen: "s1" }}>
    <ControlCenterMaximizeScope shown={shown}>
      <Card />
      {children}
    </ControlCenterMaximizeScope>
    <Records />
  </AnchorsProvider>
)

test("隠した中身の物のレコードは名指さず、見えるようになれば名指し、また隠せば外す", () => {
  const view = render(<Tree shown={false} />)
  const card = view.getByTestId("card")
  expect(seen).toEqual([])
  expect(anchorOf(card)).toBeUndefined()

  view.rerender(<Tree shown={true} />)
  expect(seen).toEqual([TICKET])
  expect(anchorOf(view.getByTestId("card"))).toBe(TICKET.id)

  view.rerender(<Tree shown={false} />)
  expect(seen).toEqual([])
  // 外した要素は、押した物や四角で囲んだ物としても拾わない
  expect(anchorOf(view.getByTestId("card"))).toBeUndefined()
  view.unmount()
})

test("枠に包まれていない物は、いつも名指す", () => {
  const view = render(
    <AnchorsProvider place={{ stage: NO_STAGE, screen: "s1" }}>
      <Card />
      <Records />
    </AnchorsProvider>,
  )
  expect(seen).toEqual([TICKET])
  view.unmount()
})

function Region() {
  return <div data-testid="region" ref={useScreenRegionRef("p:rows")} />
}
const regionOf = (el: HTMLElement) => el.getAttribute(REGION_ATTR)

test("隠すペインの中身は物も画面区画も名乗らず、見せれば名乗る。外の枠が隠していれば、ペインを見せても名乗らない", () => {
  const Panes = ({ frame, pane }: { frame: boolean; pane: boolean }) => (
    <AnchorsProvider place={{ stage: NO_STAGE, screen: "s1" }}>
      <ControlCenterMaximizeScope shown={frame}>
        <HiddenPaneScope shown={pane}>
          <Card />
          <Region />
        </HiddenPaneScope>
      </ControlCenterMaximizeScope>
    </AnchorsProvider>
  )
  const view = render(<Panes frame={true} pane={false} />)
  const named = () => [anchorOf(view.getByTestId("card")), regionOf(view.getByTestId("region"))]
  expect(named()).toEqual([undefined, null])
  view.rerender(<Panes frame={true} pane={true} />)
  expect(named()).toEqual([TICKET.id, "p:rows"])
  view.rerender(<Panes frame={false} pane={true} />)
  expect(named()).toEqual([undefined, null])
  view.unmount()
})
