// Star view and dialogs, grid component, and the button that applies mint
import { type ShapeAddArgs, settingOr, type z } from "matomezu"
import {
  Dialog,
  type DialogProps,
  type ItemViewProps,
  type SettingControlProps,
  useCommand,
  useMessages,
} from "matomezu/ui"
import { USE_MINT } from "."
import type { STAR } from "./board"
import { kit } from "./kit"

type StarProps = z.output<(typeof STAR)["props"]>

const starPoints = (n: number, w: number, h: number) =>
  Array.from({ length: n * 2 }, (_, i) => {
    const r = i % 2 === 0 ? 0.5 : 0.22
    const a = (Math.PI * i) / n - Math.PI / 2
    return `${w / 2 + Math.cos(a) * r * w},${h / 2 + Math.sin(a) * r * h}`
  }).join(" ")

export function StarView({ props, size }: ItemViewProps<StarProps>) {
  return (
    <svg width={size.w} height={size.h} role="img" aria-label={props.caption} data-ex3-star={props.points}>
      <polygon points={starPoints(props.points, size.w, size.h)} fill={"var(--star-fill)"} />
      <text x={size.w / 2} y={size.h / 2} textAnchor="middle" dominantBaseline="middle">
        {props.caption}
      </text>
    </svg>
  )
}

export const STAR_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <polygon points={starPoints(5, 24, 24)} />
  </svg>
)

export function AddStarDialog({ onClose }: DialogProps<ShapeAddArgs>) {
  const t = useMessages(kit)
  return (
    <Dialog title={t("addStar")} onClose={onClose}>
      {null}
    </Dialog>
  )
}

export function EditStarDialog({ onClose }: DialogProps<{ page: string; item: string }>) {
  const t = useMessages(kit)
  return (
    <Dialog title={t("editStar")} onClose={onClose}>
      {null}
    </Dialog>
  )
}

export function GridSetting({ label, value, inherited, onChange }: SettingControlProps<boolean>) {
  return (
    <label>
      <input
        type="checkbox"
        checked={settingOr(value, settingOr(inherited, false))}
        onChange={e => onChange(e.target.checked)}
      />
      {label}
    </label>
  )
}

// Button for the row below the stage. Not shown unless a book with paper is open
export function MintButton() {
  const mint = useCommand(USE_MINT.id)
  const t = useMessages(kit)
  if (!mint.shown) return null
  return (
    <button type="button" onClick={() => mint.run()}>
      {t(mint.title)}
    </button>
  )
}
