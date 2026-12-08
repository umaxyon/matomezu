// 判断のひし形のビュー・追加と編集のダイアログ・流れの向きのコンポーネント
import { type MessageKey, NO_ITEM, NO_PAGE, type ShapeAddArgs, settingOr, WRITTEN, type z } from "matomezu"
import {
  Dialog,
  type DialogProps,
  type ItemViewProps,
  type SettingControlProps,
  TextField,
  useItem,
  useMessages,
  usePageById,
  usePerform,
} from "matomezu/ui"
import { useState } from "react"
import { ANSWER, DIAMOND } from "./flow"
import { kit } from "./kit"

type DiamondProps = z.output<(typeof DIAMOND)["props"]>

export function DiamondView({ props, size }: ItemViewProps<DiamondProps>) {
  return (
    <svg width={size.w} height={size.h} role="img" aria-label={props.caption} data-ex2-diamond={props.answer ?? ""}>
      <polygon
        points={`${size.w / 2},0 ${size.w},${size.h / 2} ${size.w / 2},${size.h} 0,${size.h / 2}`}
        fill={"var(--diamond-fill)"}
      />
      <text x={size.w / 2} y={size.h / 2} textAnchor="middle" dominantBaseline="middle">
        {props.caption}
      </text>
    </svg>
  )
}

export const DIAMOND_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <polygon points="12,4 20,12 12,20 4,12" />
  </svg>
)

// 追加のダイアログは項目の値を決めて、開いた側（紙）が渡した置き方 place に渡すだけ（置く所・置く・選ぶは開いた側が持つ）。
// 断られれば閉じずに、返った断りの文を出す
export function AddDiamondDialog({ args, onClose }: DialogProps<ShapeAddArgs>) {
  const t = useMessages(kit)
  const [caption, setCaption] = useState("")
  const [refused, setRefused] = useState<MessageKey | null>(null)
  const add = () => {
    const no = args.place({ caption })
    if (no === WRITTEN) onClose()
    else setRefused(no)
  }
  return (
    <Dialog title={t("addDecision")} onClose={onClose}>
      <label>
        {t("caption")}
        <TextField value={caption} onChange={e => setCaption(e.target.value)} />
      </label>
      {refused && <p role="alert">{t(refused)}</p>}
      <button type="button" onClick={add}>
        {t("add")}
      </button>
    </Dialog>
  )
}

// 今の答えのボタンを押された見た目にする（useItem で開いた判断のひし形を読む）。どのページの判断かを、usePageById で引いたページの名前で添える
export function EditDiamondDialog({ args, onClose }: DialogProps<{ page: string; item: string }>) {
  const t = useMessages(kit)
  const found = useItem(args.page, args.item, DIAMOND.id)
  const diamond = found === NO_ITEM ? undefined : found
  const page = usePageById(args.page)
  const perform = usePerform()
  const answer = (value: "yes" | "no") => {
    if (perform(ANSWER.id, { item: args.item, answer: value }, { page: args.page }).ok) onClose()
  }
  return (
    <Dialog title={t("editDecision")} onClose={onClose}>
      <p data-ex2-page>{page === NO_PAGE ? undefined : page.title}</p>
      <p>{diamond?.props.caption}</p>
      <button type="button" aria-pressed={diamond?.props.answer === "yes"} onClick={() => answer("yes")}>
        {t("yes")}
      </button>
      <button type="button" aria-pressed={diamond?.props.answer === "no"} onClick={() => answer("no")}>
        {t("no")}
      </button>
    </Dialog>
  )
}

export function DirectionSetting({ label, value, inherited, onChange }: SettingControlProps<"down" | "right">) {
  const t = useMessages(kit)
  return (
    <label>
      {label}
      <select
        value={settingOr(value, settingOr(inherited, undefined))}
        onChange={e => onChange(e.target.value as "down" | "right")}
      >
        <option value="down">{t("down")}</option>
        <option value="right">{t("right")}</option>
      </select>
    </label>
  )
}
