// フッタメニューの、囲みを引いて置くボタン（くり返し・条件・分岐）。シーケンス図を直せる窓で、背景編集モードでない間だけ出す
import { useCommand, useMessages } from "../../../../plugin-api/ui"
import { FooterMenuButton } from "../../../base/ui"
import { DRAW_FRAMES } from "../frame-draw"
import { FRAME_ICONS } from "../icons"
import { kit } from "../kit"

function FrameTool({ id }: { id: (typeof DRAW_FRAMES)[number]["id"] }) {
  const t = useMessages(kit)
  const draw = useCommand(id)
  if (!draw.shown) return null
  return (
    <FooterMenuButton
      label={t(draw.title)}
      command={id}
      pressed={draw.active}
      disabled={!draw.enabled}
      onClick={() => draw.run()}
    >
      {FRAME_ICONS[id]}
    </FooterMenuButton>
  )
}

export const FrameTools = () => DRAW_FRAMES.map(d => <FrameTool key={d.id} id={d.id} />)
