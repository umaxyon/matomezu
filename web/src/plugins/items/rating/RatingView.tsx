// 星の段階評価のビュー: 星の列（と、出すなら値の数）をピクトの所に、字をそのすぐ下に、テキスト最大幅で折り返した行で置く（rating.ts の ratingLayout）。
// 星を押して動かさずに離すと、その星までの値にする（同じ値なら 0。0.5 刻みなら星の左半分で半分）。ダブルクリックの 2 回の押しで値が変わらないよう、少し待ってから書く。
// Ctrl（Mac は ⌘）を押しながらは、選ぶだけで値を変えない。押すことは紙へも渡すので、選んでいなければ選ぶのと同時に値が変わり、動かせば形を運ぶ。
// 1 つだけ選んでいる間は、項目の枠の右に立つスタンドに星の数のつまみを出し（星の列の高さの真ん中。引く間は星の数をビューに持ち、離したら 1 回で書く）、形の上にバー（RatingBar.tsx）を立てる。
// 形のどこかをダブルクリックするか、選んで Enter を押すと、字をその場で書く（commands.ts。Enter は自分の要素が名乗るキーの範囲で受け、1 つだけ選ばれたときに焦点がどこにも無ければ自分に入れる。書いている間は、字の行の代わりに入力Formを描く）。
// 書けない（認可ステップが止めた・ロック）ときと、選択の道具でないとき・置こうとしている間は、星を押しても値を変えない（書けなければ、つまみも出さない）
import { type CSSProperties, type PointerEvent, useEffect, useRef, useState } from "react"
import { type ItemProps, NO_PLACING, NO_STAGE } from "../../../plugin-api"
import {
  type ItemViewProps,
  useActions,
  useAllowed,
  useCommand,
  useMessages,
  useStagePick,
} from "../../../plugin-api/ui"
import { ART_LOOK, DRAG_START, NO_DRAFT } from "../../base"
import {
  FigureCaption,
  inTextAssist,
  NO_WRITING,
  onPressAnywhere,
  RichInput,
  type RichInputHandle,
  Stand,
  useInPlaceInput,
} from "../../base/ui"
import {
  CAPTION_WRITE,
  RATING_DRAFT,
  RATING_KEY_SCOPE,
  RATING_SET,
  RATING_WRITE_COMMIT,
  RATING_WRITE_KEY_SCOPE,
  RATING_WRITE_START,
} from "./commands"
import { kit } from "./kit"
import { RatingBar } from "./RatingBar"
import styles from "./RatingView.module.css"
import {
  draggedMax,
  numberFont,
  pressedValue,
  type RATING,
  type RatingProps,
  ratingLayout,
  ratingVars,
  starGap,
  starsWidth,
  valueText,
  withMax,
} from "./rating"

type Props = ItemProps<typeof RATING.id>

const SELECT_TOOL = "@matomezu/base:select"

// 星の形（20×20 の中。上の頂点から時計回り）
const STAR = "10,0.5 12.65,6.86 19.51,7.41 14.28,11.89 15.88,18.59 10,15 4.12,18.59 5.72,11.89 0.49,7.41 7.35,6.86"

// 星を押したときに覚えておく物: ポインタと押した所
interface Press {
  pointer: number
  x: number
  y: number
}

// 星の数のつまみの半径と線の太さ（画面の px。スタンドに描くので倍率で大きさを変えない）
const GRIP_R = 5
const GRIP_LINE = 1.5
const GRIP_BOX = 2 * (GRIP_R + GRIP_LINE)
// 星を 1 回押してから値を書くまで待つ間（ms）。この間に 2 回目が来ればダブルクリックで、値は変えずに字を書き始める
const DOUBLE_PRESS_WAIT = 400

export function RatingView({ id, props, size, zoom }: ItemViewProps<Props>) {
  const t = useMessages(kit)
  const stage = useStagePick(at => ({
    only: at !== NO_STAGE && at.selection.length === 1 && at.selection[0] === id,
    editing: at === NO_STAGE ? "none" : at.editing,
    pans: at !== NO_STAGE && at.pans,
    // 星を押して値を変えられる間（選択の道具で、置こうとしていない）
    presses: at !== NO_STAGE && at.tool === SELECT_TOOL && at.placing === NO_PLACING,
  }))
  const { select } = useActions()
  const set = useCommand(RATING_SET.id)
  const start = useCommand(RATING_WRITE_START.id)
  const writable = useAllowed("@matomezu/paper:item-update", { ids: [id] }).ok && set.enabled
  const writing = stage.only && stage.editing === CAPTION_WRITE
  const input = useInPlaceInput(kit, RATING_DRAFT, {
    target: writing ? id : NO_WRITING,
    active: writing,
    keyScope: RATING_WRITE_KEY_SCOPE.id,
    commit: RATING_WRITE_COMMIT.id,
  })
  // 星の数のつまみを引いている間のポインタ・押した所と星の列の右の端の差・星の数（引いていなければ null）
  const [drag, setDrag] = useState<{ pointer: number; offset: number; max: number } | null>(null)
  const dragMax = drag === null ? null : drag.max
  const shown: RatingProps = dragMax === null ? props : { ...props, ...withMax(props, dragMax) }
  const { figure, text, lines, align } = ratingLayout(shown, size.w)
  const pict = useRef<SVGSVGElement>(null)
  const press = useRef<Press | null>(null)
  // 押して離した星の値（書くのはクリックが 1 回と決まってから）と、書くまでの待ち
  const chosen = useRef<number | null>(null)
  const wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stopWait = () => clearTimeout(wait.current)
  useEffect(() => () => clearTimeout(wait.current), [])

  // ピクトの左の端からの x（ピクトの座標。倍率に依らない）
  const xIn = (clientX: number) => {
    const r = pict.current?.getBoundingClientRect()
    return r && r.width > 0 ? ((clientX - r.left) * figure.w) / r.width : 0
  }
  const starPress = {
    onPointerDown: (e: PointerEvent) => {
      press.current =
        e.button === 0 && !e.ctrlKey && !e.metaKey && !stage.pans && stage.presses && writable
          ? { pointer: e.pointerId, x: e.clientX, y: e.clientY }
          : null
    },
    onPointerUp: (e: PointerEvent) => {
      const p = press.current
      press.current = null
      chosen.current = null
      if (!p || p.pointer !== e.pointerId || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= DRAG_START) return
      const x = xIn(e.clientX)
      if (x > starsWidth(props)) return // 値の数の所
      chosen.current = pressedValue(props, x)
    },
    // クリックの 1 回目は待ってから書き、2 回目（ダブルクリック）が来たら書かない
    onClick: (e: { detail: number }) => {
      stopWait()
      const value = chosen.current
      chosen.current = null
      if (value === null || e.detail > 1) return
      wait.current = setTimeout(() => set.run({ item: id, props: { value } }), DOUBLE_PRESS_WAIT)
    },
  }
  // 星の数のつまみ: 引く間は星の数をビューに持ち、離したら 1 回で書く（星の数が変わらなければ書かない）
  const grip = {
    onPointerDown: (e: PointerEvent<SVGCircleElement>) => {
      if (e.button !== 0) return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      setDrag({ pointer: e.pointerId, offset: xIn(e.clientX) - starsWidth(props), max: props.max })
    },
    onPointerMove: (e: PointerEvent<SVGCircleElement>) => {
      if (drag?.pointer !== e.pointerId) return
      // 押した所と星の列の右の端の差を引いて、星の列の右の端の所にする
      setDrag({ ...drag, max: draggedMax(props, xIn(e.clientX) - drag.offset) })
    },
    onPointerUp: (e: PointerEvent<SVGCircleElement>) => {
      e.stopPropagation()
      if (drag?.pointer !== e.pointerId) return
      setDrag(null)
      if (drag.max !== props.max) set.run({ item: id, props: withMax(props, drag.max) })
    },
    onPointerCancel: () => setDrag(null),
    onDoubleClick: (e: { stopPropagation(): void }) => e.stopPropagation(),
  }
  // 1 つだけ選ばれたとき、どこにも焦点が無ければ自分に焦点を入れる（Enter で字を書き始められるように）。書き終えたときも戻す
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!stage.only || writing) return
    const now = document.activeElement
    if (!now || now === document.body) root.current?.focus({ preventScroll: true })
  }, [stage.only, writing])
  // 入力Formと入力Form の補助の外を押したら、選びが替わるより先に書き終える
  const editor = useRef<RichInputHandle>(null)
  const settle = useRef(input.settle)
  settle.current = input.settle
  useEffect(() => {
    if (!writing) return
    return onPressAnywhere((e: globalThis.PointerEvent) => {
      const at = e.target instanceof Element ? e.target : null
      if (at && (editor.current?.element?.contains(at) || inTextAssist(at))) return
      settle.current()
    })
  }, [writing])
  const draft = input.text === NO_DRAFT ? props.caption : input.text
  const room = Math.max(size.w - 2 * ART_LOOK.padX, 1)
  // つまみの中心の高さ（スタンドの上の端、つまり項目の上の辺から。画面の px）
  const gripY = (figure.y + shown.starSize / 2) * zoom
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: ダブルクリックで字を書くのは、選んで Enter でもできる
    <div
      ref={root}
      className={styles.rating}
      style={ratingVars(props.color) as CSSProperties}
      data-color={props.color}
      data-key-scope={RATING_KEY_SCOPE.id}
      tabIndex={-1}
      onDoubleClick={() => {
        stopWait()
        if (stage.pans || !start.shown || !start.enabled) return
        select([id])
        start.run()
      }}
    >
      <svg
        ref={pict}
        className={styles.pict}
        style={{ left: figure.x, top: figure.y }}
        width={figure.w}
        height={figure.h}
        viewBox={`0 0 ${figure.w} ${figure.h}`}
        role="img"
        aria-label={t("Star rating {value} of {max}", { value: valueText(shown), max: shown.max })}
        {...starPress}
      >
        <Stars p={shown} />
        {shown.valueShown === "shown" && (
          <text
            className={styles.number}
            x={starsWidth(shown) + starGap(shown.starSize)}
            y={shown.starSize / 2}
            dominantBaseline="central"
            style={{ fontSize: numberFont(shown.starSize).size }}
          >
            {valueText(shown)}
          </text>
        )}
      </svg>
      {stage.only && writable && !writing && (
        // 星の数のつまみ: 項目の枠のつまみと重ならないよう、項目の右に立つスタンドに、星の列の高さで描く
        <Stand anchor={id} side="right" through>
          <svg className={styles.gripStand} width={GRIP_BOX} height={gripY + GRIP_BOX / 2} aria-hidden="false">
            <title>{t("Number of stars")}</title>
            <circle
              className={styles.grip}
              cx={GRIP_BOX / 2}
              cy={gripY}
              r={GRIP_R}
              strokeWidth={GRIP_LINE}
              data-grip="max"
              aria-label={t("Number of stars")}
              {...grip}
            />
          </svg>
        </Stand>
      )}
      {writing ? (
        <RichInput
          marks="rich"
          ref={editor}
          {...input.input}
          className={styles.editor}
          label={t("Caption")}
          value={draft}
          style={{ left: ART_LOOK.padX, top: text.y, width: room }}
        />
      ) : (
        lines.length > 0 && (
          <div className={styles.caption} style={{ left: text.x, top: text.y, width: text.w }}>
            <FigureCaption lines={lines} align={align} />
          </div>
        )
      )}
      {stage.only && !writing && <RatingBar item={id} props={props} />}
    </div>
  )
}

// 星の列: 値の所まで塗り、0.5 なら星の左半分を塗る
function Stars({ p }: { p: Pick<RatingProps, "value" | "max" | "starSize"> }) {
  const pitch = p.starSize + starGap(p.starSize)
  return (
    <>
      {Array.from({ length: p.max }, (_, n) => n).map(i => {
        const fill = Math.max(0, Math.min(1, p.value - i))
        return (
          <svg
            key={i}
            x={i * pitch}
            y={0}
            width={p.starSize}
            height={p.starSize}
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <polygon className={styles.empty} points={STAR} />
            {fill > 0 && (
              <svg width={20 * fill} height={20} viewBox={`0 0 ${20 * fill} 20`} overflow="hidden" aria-hidden="true">
                <polygon className={styles.filled} points={STAR} />
              </svg>
            )}
          </svg>
        )
      })}
    </>
  )
}
