// 枠が描いたまま隠している中身（コントロールセンターのコンテンツエリアの後ろの画面など）の物は、アンカーの表に知らせない（M-0421）。
// 隠した中身も大きさを持って後ろに描かれているので、知らせると、そのレコードの伝言の吹き出しが見えている中身の上に立ってしまう
import { expect, test } from "bun:test"
import { render } from "@testing-library/react"
import type { ReactNode } from "react"
import { NO_STAGE } from "../../../web/src/core/stage"
import { AnchorsProvider, useAnchoredRecords, useAnchorRef } from "../../../web/src/plugins/base/stand/anchor-context"
import { anchorOf } from "../../../web/src/plugins/base/stand/anchor-find"
import { ControlCenterMaximizeScope } from "../../../web/src/plugins/base/window/maximize"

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
