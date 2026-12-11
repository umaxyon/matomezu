// 形のダイアログ: 追加と編集で同じ並び（キャプション・色、回せる形は 90 度回転の切り替え、星形は字の大きさ。編集では、字の置き場を変えられる形に字を外に出す切り替え。キャプションの名前の右に、左・中央・右の寄せ）。形は聞かない（置く形は道具箱で決まっている）。
// 色は色を選ぶポップアップで、ページのテーマの代表色か、好きな色を選ぶ。
// 編集では、選んだ寄せ・色を決める前から形に重ねて見せる（ダイアログの下書き。確定で書き、キャンセルでは元のまま）。
// 置けない（紙からはみ出すなど）ときは閉じずに理由を出す。
// 追加は決めた項目の値を、開いた側が渡した置き方（ShapeAddArgs の place）に渡す（置く・選ぶ・断りの文は開いた側が持つ）。編集は形の項目を、開いた側が渡した書き方（ShapeEditArgs の update）で書き換える

import { useEffect, useId, useState } from "react"
import {
  type ItemProps,
  type MessageKey,
  NO_ITEM,
  NO_OUTERMOST,
  NO_PAGE,
  type ShapeAddArgs,
  type ShapeEditArgs,
  WRITTEN,
} from "../../../plugin-api"
import { type DialogProps, useCoreCatalog, useItem, useMessages, usePageById } from "../../../plugin-api/ui"
import { TEXT_LOOK } from "../../base"
import {
  ActionButton,
  CaptionField,
  ColorPicker,
  Dialog,
  Form,
  NO_COLOR,
  NO_SWATCHES,
  Problem,
  rowClass,
  Switch,
  useDialogPreview,
  useOutermostOf,
  usePageTheme,
  useSwatches,
} from "../../base/ui"
import { kit } from "./kit"
import {
  CAPTION_SIZE,
  PLACEABLE,
  type ROUNDED,
  SHAPE_FILL,
  SHAPES,
  SIZED_CAPTION,
  startTurned,
  TURNABLE,
} from "./shapes"

// 形の項目（回せる形は向き turned も、星形は字の大きさ captionSize も持ち、寄せ captionAlign は持たない。字の置き場 captionPlace は、変えられる形だけが持つ）
type ShapeProps = Omit<ItemProps<typeof ROUNDED.item.id>, "captionAlign" | "captionPlace"> &
  Partial<Pick<ItemProps<typeof ROUNDED.item.id>, "captionAlign" | "captionPlace">> & {
    turned?: boolean
    captionSize?: number
  }

// 選んだそばから形に見せる項目（寄せ・色）
type Look = Pick<ShapeProps, "captionAlign" | "color">

// 編集のダイアログが開く形の id
const SHAPE_IDS = SHAPES.map(s => s.item.id)
const EMPTY: ShapeProps = { caption: "", captionAlign: "center" }

// 形 item を置く追加のダイアログ。回せる形（turnable）は、ページのタイプが渡す指定（ShapeOptions の turned）で最初の向きを選ぶ
// 字の大きさを持つ形（星形。SIZED_CAPTION）は、字の大きさの入力を出す
export function addShapeDialog(item: string, turnable = false) {
  return function AddShapeDialog({ args, onClose }: DialogProps<ShapeAddArgs>) {
    const outermost = useOutermostOf()
    const pageTheme = usePageTheme()
    const catalog = useCoreCatalog()
    const page = usePageById(args.page)
    const turned = page !== NO_PAGE && startTurned(catalog, page, item)
    const add = (props: ShapeProps) => {
      const no = args.place(props)
      if (no === WRITTEN) onClose()
      return no === WRITTEN ? null : no
    }
    return (
      <ShapeDialog
        title={kit.message("Add shape")}
        submit={kit.message("Add")}
        start={turnable ? { ...EMPTY, turned } : EMPTY}
        sized={SIZED_CAPTION.includes(item)}
        pageTheme={pageTheme}
        ready={outermost !== NO_OUTERMOST}
        onSubmit={add}
        onClose={onClose}
      />
    )
  }
}

export function EditShapeDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const outermost = useOutermostOf()
  const pageTheme = usePageTheme()
  const placed = useItem(args.page, args.item, SHAPE_IDS)
  // 回せる形は、向きの切り替えを出す（向きを書いていないデータは縦向き）
  const props: ShapeProps | undefined = placed === NO_ITEM ? undefined : placed.props
  const turnedStart =
    props && placed !== NO_ITEM && TURNABLE.includes(placed.item) ? { ...props, turned: props.turned ?? false } : props
  // 字の置き場を変えられる形は、字を外に出す切り替えを出す（書いていないデータは中）
  const start =
    turnedStart && placed !== NO_ITEM && PLACEABLE.includes(placed.item)
      ? { ...turnedStart, captionPlace: turnedStart.captionPlace ?? "inside" }
      : turnedStart
  const preview = useDialogPreview<Look>(args.item)
  if (outermost === NO_OUTERMOST || !start) return null
  const update = (props: ShapeProps) => {
    // 色の「なし」に戻したら、形の色の項目を消す
    const refused = args.update({ ...props, color: props.color ?? null })
    if (refused === WRITTEN) onClose()
    return refused === WRITTEN ? null : refused
  }
  return (
    <ShapeDialog
      title={kit.message("Edit shape")}
      submit={kit.message("OK")}
      start={start}
      sized={placed !== NO_ITEM && SIZED_CAPTION.includes(placed.item)}
      pageTheme={pageTheme}
      ready
      onSubmit={update}
      onPreview={preview}
      onClose={onClose}
    />
  )
}

function ShapeDialog({
  title,
  submit,
  start,
  sized,
  pageTheme,
  ready,
  onSubmit,
  onPreview,
  onClose,
}: {
  title: MessageKey
  submit: MessageKey
  start: ShapeProps
  sized: boolean // 字の大きさの入力を出し、寄せは出さない（字を切らずにはみ出す星形。SIZED_CAPTION）
  pageTheme: string // ページのテーマの id（色の見本に使う）
  ready: boolean
  onSubmit: (props: ShapeProps) => MessageKey | null // 断られたわけの文言（決められたら null）
  onPreview?: (look: Look | null) => void // 寄せ・色を選んだ（元の値に戻せば null。無ければ見せない）
  onClose: () => void
}) {
  const t = useMessages(kit)
  const form = useId()
  const [head, setHead] = useState({ caption: start.caption, captionAlign: start.captionAlign ?? "center" }) // キャプションと寄せ
  const { caption, captionAlign } = head
  const [color, setColor] = useState(start.color)
  const [turned, setTurned] = useState(start.turned)
  const [place, setPlace] = useState(start.captionPlace)
  // 字の大きさ: 打っている間は文字で持ち、数として読めて範囲の中なら size に取る。外へ出たら取った数に戻す。
  // 書くのは、もとから書いてあるか、既定の大きさから変えたときだけ
  const [size, setSize] = useState(start.captionSize ?? TEXT_LOOK.caption.size)
  const [sizeText, setSizeText] = useState(String(size))
  const writesSize = sized && (start.captionSize !== undefined || size !== TEXT_LOOK.caption.size)
  const sizeId = useId()
  // 色の見本: ページのテーマの代表色と塗り
  const swatches = useSwatches(pageTheme, SHAPE_FILL)
  const changed = captionAlign !== (start.captionAlign ?? "center") || color !== start.color
  useEffect(() => {
    onPreview?.(changed ? { captionAlign, color } : null)
  }, [changed, captionAlign, color, onPreview])
  const [refused, setRefused] = useState<MessageKey | null>(null) // 断られたわけの文言
  return (
    <Dialog
      title={t(title)}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {t(submit)}
          </ActionButton>
        </>
      }
    >
      <Form
        id={form}
        ready={ready}
        onSubmit={() => {
          const no = onSubmit({
            caption,
            ...(sized ? {} : { captionAlign }),
            ...(color ? { color } : {}),
            ...(turned === undefined ? {} : { turned }),
            ...(place === undefined ? {} : { captionPlace: place }),
            ...(writesSize ? { captionSize: size } : {}),
          })
          setRefused(no)
        }}
      >
        <CaptionField text={head} onChange={setHead} alignable={!sized} />
        {swatches !== NO_SWATCHES && (
          <div className={rowClass}>
            <span>{t("Color")}</span>
            <ColorPicker
              label={t("Color")}
              value={color ?? NO_COLOR}
              palette={swatches.palette}
              none={swatches.none}
              onChange={c => setColor(c === NO_COLOR ? undefined : c)}
            />
          </div>
        )}
        {turned !== undefined && (
          <div className={rowClass}>
            <span>{t("Rotate 90°")}</span>
            <Switch label={t("Rotate 90°")} checked={turned} onChange={setTurned} />
          </div>
        )}
        {place !== undefined && (
          <div className={rowClass}>
            <span>{t("Caption outside")}</span>
            <Switch
              label={t("Caption outside")}
              checked={place === "outside"}
              onChange={on => setPlace(on ? "outside" : "inside")}
            />
          </div>
        )}
        {sized && (
          <div className={rowClass}>
            <label htmlFor={sizeId}>{t("Caption size")}</label>
            <input
              id={sizeId}
              type="number"
              min={CAPTION_SIZE.min}
              max={CAPTION_SIZE.max}
              step={1}
              value={sizeText}
              onChange={e => {
                setSizeText(e.target.value)
                const n = Number(e.target.value)
                if (e.target.value.trim() !== "" && n >= CAPTION_SIZE.min && n <= CAPTION_SIZE.max) setSize(n)
              }}
              onBlur={() => setSizeText(String(size))}
            />
          </div>
        )}
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
