// 描画シェイプ 1 つの絵: 書いた位置と大きさに、角度（rotation）を枠の中心でかけて、アイテムのビューを描く。
// 操作を受けるレイヤー（SlideLayer）は edit を渡す: アイテムに操作の印（data-item）とアンカーを付け、文字枠は書き換え中なら、文字の装飾を見たまま書く入力Form（base の RichInput）と、その上の装飾のボックス（RichBar）にする。
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { PlacedShape, Rect } from "../../../../plugin-api"
import { useCoreCatalog, useMessages } from "../../../../plugin-api/ui"
import {
  NOT_COMPOSING,
  RichBar,
  RichInput,
  type RichInputHandle,
  type SearchLit,
  Stand,
  useAnchorRef,
  useEndWhenBlocked,
} from "../../../base/ui"
import { SLIDE_SET } from "../commands"
import {
  NOT_TEXT_ITEM,
  type OneLineTextRule,
  oneLineTextRuleOf,
  type TextItemRule,
  textItemRuleOf,
} from "../item-rules"
import { kit } from "../kit"
import { alignOf, type FractionPoint, vAlignOf } from "../props"
import { alignedFittedRect, rotationOf, roundRect } from "../rect"
import { TextBoxShape } from "../SlideItemViews"
import { SLIDE_TEXT_KEY_SCOPE } from "../scope"
import { tailInFrame } from "../slide"
import face from "../TextFace.module.css"
import {
  DEFAULT_FONT_SIZE,
  TEXT_LINE_HEIGHT,
  textBoxInset,
  textDrawnVAlign,
  textFitSize,
  textFrameLines,
  textLinesHeight,
  textVShift,
  wrapsIn,
} from "../text-fit"
import { SlideShapeContent, useSlideItemView } from "./item-view"
import { SlideItemBox } from "./SlideItemBox"
import styles from "./SlideLayer.module.css"

export interface SlideItemEdit {
  editing: boolean
  found: SearchLit // 検索の当たりの光り方
  // 書き換えを決める。text は書いた文字、grown は文字に合わせた枠（枠が変わらなければ null）。やめるのはコマンド（Escape）
  onCommit: (text: string, grown: Rect | null, tail?: FractionPoint) => void
}

export function SlideItem({ shape, zoom, edit }: { shape: PlacedShape; zoom: number; edit?: SlideItemEdit }) {
  const anchor = useAnchorRef()
  const { View, tokens } = useSlideItemView(shape.item)
  const catalog = useCoreCatalog()
  const rule = textItemRuleOf(catalog, shape.item)
  const lineRule = oneLineTextRuleOf(catalog, shape.item)
  const [grown, setGrown] = useState<Rect | null>(null) // 書き換えている間、文字に合わせた枠
  const editing = edit?.editing === true
  // 書き換えが終わったら、文字に合わせた枠を捨てる（決めたときのほか、やめたときと、書けなくなって捨てたときも）
  useEffect(() => {
    if (!editing) setGrown(null)
  }, [editing])
  const rect = editing && grown ? grown : { x: shape.x, y: shape.y, w: shape.w ?? 0, h: shape.h ?? 0 }
  const rotation = rotationOf(shape)
  return (
    <SlideItemBox
      rect={rect}
      rotation={rotation}
      tokens={tokens}
      className={styles.item}
      ref={edit ? anchor(shape.id) : undefined}
      item={edit ? shape.id : undefined}
      cursor={edit ? undefined : "default"}
      found={edit?.found}
    >
      {edit && editing && rule !== NOT_TEXT_ITEM ? (
        <TextEditor shape={shape as TextShape} rule={rule} onGrow={setGrown} onCommit={edit.onCommit} />
      ) : edit && editing && lineRule !== NOT_TEXT_ITEM ? (
        <>
          {View && (
            <SlideShapeContent
              shape={{ ...shape, props: { ...shape.props, text: "" } } as PlacedShape}
              View={View}
              zoom={zoom}
            />
          )}
          <OneLineTextEditor shape={shape as TextShape} rule={lineRule} onCommit={text => edit.onCommit(text, null)} />
        </>
      ) : (
        View && <SlideShapeContent shape={editing && grown ? { ...shape, ...grown } : shape} View={View} zoom={zoom} />
      )}
    </SlideItemBox>
  )
}

// 字を書くアイテム（文字枠・吹き出し）。項目は字の所だけを読み、字の置き方などは定義の text（textItemRuleOf）から引く
type TextShape = PlacedShape & {
  props: {
    text: string
    tailFixed?: boolean
    align?: "left" | "center" | "right"
    vAlign?: "top" | "middle" | "bottom"
  }
}

// 文字枠・吹き出しの文字を書き換える入力Form（文字の装飾を見たまま書く。上に装飾のボックス。文字枠と同じ文字の大きさ・そろえ）。外へ出ると決める。やめるのは、入力Form が名乗る範囲 SLIDE_TEXT_KEY_SCOPE の
// Escape のキーバインド（書き換えを終えて、この入力Form を外す。外したあとに焦点が外れても決めない）。書いている間に決められなくなったら（ロックなど）、字を捨てて終える。
// 書いている間、枠を文字の幅と高さに寄せる（増えれば広がり、減れば縮む。寄せた辺は動かない。日本語の変換中は、確定する前の字も入れて寄せる）。
// 始めから折り返している枠（狭くした枠）は幅を変えず、高さだけを文字に寄せる。文字を変えるまでは枠を変えない
function TextEditor({
  shape,
  rule,
  onGrow,
  onCommit,
}: {
  shape: TextShape
  rule: TextItemRule
  onGrow: (rect: Rect) => void
  onCommit: SlideItemEdit["onCommit"]
}) {
  const props = shape.props
  const look = rule.look(props)
  const [text, setText] = useState(props.text)
  const [composing, setComposing] = useState<string | typeof NOT_COMPOSING>(NOT_COMPOSING) // 変換中の字も入れた全部の字（枠を寄せるのにだけ使う）
  const [wraps, setWraps] = useState<boolean | null>(null) // 始めから折り返している枠か（始めに 1 度だけ測る）
  const ended = useRef(false) // 書き換えが外で終わり、この入力Form を外しているところ
  useLayoutEffect(() => {
    ended.current = false
    return () => {
      ended.current = true
    }
  }, [])
  // 書いている字はこの入力Form の中にだけあり、書き換えが終わってこれを外せば捨てられるので、捨てる物は無い
  useEndWhenBlocked(true, SLIDE_SET.id, () => {})
  const editor = useRef<RichInputHandle>(null)
  const t = useMessages(kit)
  const rotation = rotationOf(shape)
  const base = useRef<Rect>({ x: shape.x, y: shape.y, w: shape.w ?? 0, h: shape.h ?? 0 })
  const first = useRef(props.text ?? "")
  // 確定した最新の字。変換中に焦点が外れると、変換の終わりのすぐあと、描き直す前に決めるので、描いたときの text では足りない
  const latest = useRef(props.text)
  const last = useRef<{ w: number; h: number }>({ w: base.current.w, h: base.current.h })
  const size = look.fontSize ?? DEFAULT_FONT_SIZE
  const inset = textBoxInset(look)
  const align = alignOf(props.align)
  const vAlign = vAlignOf(props.vAlign)
  // 字 written に寄せた枠の大きさ（文字を変えるまでと、折り返す枠かを測る前は、始めの大きさ）
  const fitOf = (written: string) =>
    wraps === null || written === first.current
      ? { w: base.current.w, h: base.current.h }
      : textFitSize(written, look, wraps ? base.current.w : null)
  const written = composing === NOT_COMPOSING ? text : composing
  const fit = fitOf(written)
  const lines = textFrameLines(written, look, fit.w)
  const textH = textLinesHeight(lines.length, size)
  const shift = textVShift(fit.h, inset, textH, textDrawnVAlign(written, look, fit, props.vAlign))
  const style = {
    position: "relative" as const, // 箱の絵より上に重ねる
    paddingTop: inset + shift,
    paddingRight: inset,
    paddingBottom: inset,
    paddingLeft: inset,
    fontSize: size,
    lineHeight: TEXT_LINE_HEIGHT,
    textAlign: props.align ?? "left",
    whiteSpace: wraps === true ? ("pre-wrap" as const) : ("pre" as const),
  }
  const pin = (need: { w: number; h: number }) => alignedFittedRect(base.current, rotation, need, align, vAlign)
  const tip = rule.tail?.(props)
  const tailAt = (rect: Rect) => tip && tailInFrame(tip, { rect: base.current, rotation }, { rect, rotation })
  const commit = () => {
    const size = fitOf(latest.current)
    const same = size.w === base.current.w && size.h === base.current.h
    const rect = same ? null : roundRect(pin(size))
    // 留めた尾は枠を変えるアクションが直す
    onCommit(latest.current, rect, rect && shape.props.tailFixed !== true ? tailAt(rect) : undefined)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: 寄せた大きさが変わったときと、折り返す枠かが決まったときに寄せる
  useLayoutEffect(() => {
    if (wraps === null) {
      setWraps(wrapsIn(text, look, base.current.w))
      return
    }
    if (fit.w === last.current.w && fit.h === last.current.h) return
    last.current = fit
    onGrow(pin(fit))
  }, [fit.w, fit.h, wraps])
  const tail = tailAt(pin(fit))
  return (
    <>
      {look.box && <TextBoxShape look={{ ...look, box: look.box }} size={fit} {...(tail ? { tail } : {})} />}
      <Stand anchor={shape.id} side="above">
        <RichBar target={editor} />
      </Stand>
      <RichInput
        marks="rich-heads"
        ref={editor}
        className={`${styles.editor} ${face.face}`}
        label={t(rule.title)}
        multiline
        autoFocus
        value={text}
        style={style}
        data={{ "data-key-scope": SLIDE_TEXT_KEY_SCOPE.id }}
        onChange={next => {
          latest.current = next
          setText(next)
        }}
        onCompose={setComposing}
        onBlur={() => {
          if (!ended.current) commit()
        }}
      />
    </>
  )
}

// 1 行の字を書くアイテム（矢印）の字を書き換える入力Form: 枠の中の字の置き場に 1 行で書き、枠は字で変えない（入らない字は入力の中で横に流れる）。
// 外へ出ると決め、やめるのは文字枠と同じ Escape のキーバインド
function OneLineTextEditor({
  shape,
  rule,
  onCommit,
}: {
  shape: TextShape
  rule: OneLineTextRule
  onCommit: (text: string) => void
}) {
  const [text, setText] = useState(shape.props.text)
  const latest = useRef(shape.props.text) // 確定した最新の字（文字枠と同じく、描いたときの text では足りない）
  const ended = useRef(false) // 書き換えが外で終わり、この入力Form を外しているところ
  useLayoutEffect(() => {
    ended.current = false
    return () => {
      ended.current = true
    }
  }, [])
  useEndWhenBlocked(true, SLIDE_SET.id, () => {})
  const t = useMessages(kit)
  const size = { w: shape.w ?? 0, h: shape.h ?? 0 }
  const area = rule.area(shape.props, size)
  const editor = useRef<RichInputHandle>(null)
  return (
    <>
      <Stand anchor={shape.id} side="above">
        <RichBar target={editor} />
      </Stand>
      <RichInput
        marks="rich"
        ref={editor}
        multiline={false}
        className={`${styles.editor} ${face.face}`}
        label={t(rule.title)}
        autoFocus
        value={text}
        style={{
          position: "absolute",
          left: area.x,
          top: area.y,
          width: area.w,
          height: area.h,
          fontSize: rule.fontSize(size),
          lineHeight: `${area.h}px`,
          textAlign: "center",
          whiteSpace: "pre",
          overflow: "hidden",
        }}
        data={{ "data-key-scope": SLIDE_TEXT_KEY_SCOPE.id }}
        onChange={next => {
          latest.current = next
          setText(next)
        }}
        onBlur={() => {
          if (!ended.current) onCommit(latest.current)
        }}
      />
    </>
  )
}
