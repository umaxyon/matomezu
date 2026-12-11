// 選んだ描画シェイプの上に出す物: 枠線・四隅と四辺のつまみ・回すつまみ（右上の角の斜め外）と、そばに立つバー（スタンド。上に右の端をそろえて立て、上が足りなければ下。角度（線でない物は「水平に戻す」）・見た目の入力Form。どれも絵で、名前はポインタを置くと出る）。
// 字を書き換えている間は、どれも出さない（文字のバーだけにする）。
// 枠とつまみは、アイテムと同じ位置・大きさ・角度でかける。大きさは画面の上で一定にする（紙の倍率 --paper-zoom で割る）。バーは傾けず、倍率でも変えない（スタンドが付いて動く）
import { type CSSProperties, useState } from "react"
import type { Rect } from "../../../../plugin-api"
import { useCommand, useCoreCatalog, useMessages } from "../../../../plugin-api/ui"
import { NO_FIGURE, type STRETCH_BOTH, type Stretch } from "../../../base"
import { StandBar, StandBarButton, StandBarDivider } from "../../../base/ui"
import { SLIDE_ALIGN_SELECTED, SLIDE_SET } from "../commands"
import { ANGLE_ICON, LEVEL_ICON } from "../icons"
import { kit } from "../kit"
import { normalizeAngle, pointsOnPaper } from "../rect"
import { handlePointsOf, selectionRuleOf } from "../slide"
import { TURN_GRIP, turnGripRoom } from "../turn-grip"
import { AlignMenu } from "./AlignMenu"
import styles from "./Selection.module.css"
import { StyleFields, type StyleSubject, showsGroupBar } from "./StyleFields"

export const GRIPS = [
  { id: "top-left", at: [0, 0], grip: { left: true, top: true } },
  { id: "top", at: [50, 0], grip: { top: true } },
  { id: "top-right", at: [100, 0], grip: { right: true, top: true } },
  { id: "right", at: [100, 50], grip: { right: true } },
  { id: "bottom-right", at: [100, 100], grip: { right: true, bottom: true } },
  { id: "bottom", at: [50, 100], grip: { bottom: true } },
  { id: "bottom-left", at: [0, 100], grip: { left: true, bottom: true } },
  { id: "left", at: [0, 50], grip: { left: true } },
] as const

export interface SelectedItem {
  id: string
  rect: Rect
  rotation: number
  kind: string // アイテムの種類の id
  props: Readonly<Record<string, unknown>>
  rotates: boolean // 回せるか（回すつまみと、角度・水平に戻すを出すか）
  stretch: Stretch | typeof STRETCH_BOTH // 大きさを変えられる向き（比を保つ形は角のつまみだけ）
  scaled: boolean // 拡大率を持つ（角のつまみで中身ごと拡大し、辺のつまみで枠を変える）
  figure: Rect | typeof NO_FIGURE // ピクトを持つ形の、拡大率をかけたピクトの四角（枠の左上から。ピクトの角のつまみと、左右の辺のつまみだけを出す）
}

const CORNERS = GRIPS.filter(g => g.at[0] !== 50 && g.at[1] !== 50)
const SIDES = GRIPS.filter(g => g.at[1] === 50)
const TOP_BOTTOM = GRIPS.filter(g => g.at[0] === 50)

// 大きさを変えられる向き stretch で出すつまみ（幅だけなら左右の辺、比を保つなら角だけ）。拡大率を持つ形は、角も出す
const gripsFor = (stretch: Stretch | typeof STRETCH_BOTH, scaled: boolean) =>
  stretch === "width" ? (scaled ? [...CORNERS, ...SIDES] : SIDES) : stretch === "ratio" ? CORNERS : GRIPS

// ピクトの四角 figure の線と、四隅のつまみ（ピクトの大きさを変える）
function FigureGrips({ figure }: { figure: Rect }) {
  return (
    <div className={styles.figureFrame} style={{ left: figure.x, top: figure.y, width: figure.w, height: figure.h }}>
      {CORNERS.map(g => (
        <div
          key={g.id}
          className={styles.grip}
          data-grip={g.id}
          data-figure
          style={{ left: `${g.at[0]}%`, top: `${g.at[1]}%` }}
        />
      ))}
    </div>
  )
}

export function Selection({ item, zoom }: { item: SelectedItem; zoom: number }) {
  const { rect, rotation } = item
  const t = useMessages(kit)
  const rule = selectionRuleOf(item.kind)
  return (
    <>
      <div
        className={styles.frame}
        style={{
          left: rect.x,
          top: rect.y,
          width: rect.w,
          height: rect.h,
          transform: rotation ? `rotate(${rotation}deg)` : undefined,
          ...TURN_GRIP_VARS,
        }}
      >
        {/* 点で形を変える物（線）は、枠のつまみを出さない */}
        {rule.grips !== "none" &&
          (item.figure !== NO_FIGURE
            ? SIDES
            : rule.grips === "height"
              ? TOP_BOTTOM
              : gripsFor(item.stretch, item.scaled)
          ).map(g => (
            <div
              key={g.id}
              className={styles.grip}
              data-grip={g.id}
              // ピクトを持つ形の左右の辺（テキスト最大幅）は白く、ピクトの角を塗る（紙と同じ）
              data-edge={item.figure === NO_FIGURE && (g.at[0] === 50 || g.at[1] === 50)}
              style={{ left: `${g.at[0]}%`, top: `${g.at[1]}%` }}
            />
          ))}
        {rule.grips !== "none" && item.figure !== NO_FIGURE && <FigureGrips figure={item.figure} />}
        {item.rotates && rule.turnGrip && (
          <div className={styles.rotate} data-rotate title={t("Rotate")}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M19 12a7 7 0 1 1-2.1-5M19 4v4h-4" />
            </svg>
          </div>
        )}
      </div>
      <PointHandles item={item} />
      {(item.rotates || showsGroupBar([item.kind])) && (
        <Bar item={item} gripRoom={item.rotates && rule.turnGrip ? turnGripRoom(item.rect, item.rotation, zoom) : 0} />
      )}
    </>
  )
}

// 回すつまみの置き場所を .rotate へ渡す
const TURN_GRIP_VARS = {
  "--turn-grip-gap": `${TURN_GRIP.gap}px`,
  "--turn-grip-rise": `${TURN_GRIP.rise}px`,
  "--turn-grip-size": `${TURN_GRIP.size}px`,
} as CSSProperties

// バー: 右の端を枠の右の端にそろえて上に立てる。gripRoom は、回すつまみがバーの下に入るときに、バーを上げる画面の px
function Bar({ item, gripRoom }: { item: SelectedItem; gripRoom: number }) {
  const t = useMessages(kit)
  const set = useCommand(SLIDE_SET.id)
  return (
    <StandBar anchor={item.id} align="end" room={gripRoom} label={t("Change on slide")} data-bar>
      {!item.rotates ? null : selectionRuleOf(item.kind).angle === "level" ? (
        <StandBarButton
          aria-label={t("Level")}
          title={t("Level")}
          disabled={!set.enabled || item.rotation === 0}
          onClick={() => set.run({ items: [item.id], props: { rotation: null } })}
        >
          {LEVEL_ICON}
        </StandBarButton>
      ) : (
        <AngleField key={`${item.id}:${item.rotation}`} item={item} />
      )}
      <StyleFields key={`${item.id}:${item.kind}`} subjects={[{ id: item.id, item: item.kind, props: item.props }]} />
    </StandBar>
  )
}

// 角度の数字の入力。決める（Enter か外へ出る）と角度を変える。0 は角度を消す（水平）。入力が数字でなければ元に戻す
function AngleField({ item }: { item: SelectedItem }) {
  const t = useMessages(kit)
  const set = useCommand(SLIDE_SET.id)
  const [text, setText] = useState(String(Math.round(item.rotation * 100) / 100))
  const commit = () => {
    const n = Number(text)
    if (text.trim() === "" || !Number.isFinite(n)) {
      setText(String(item.rotation))
      return
    }
    const angle = normalizeAngle(n)
    if (angle !== item.rotation) set.run({ items: [item.id], props: { rotation: angle === 0 ? null : angle } })
  }
  return (
    <label className={styles.numberField} title={t("Angle")}>
      {ANGLE_ICON}
      <input
        aria-label={t("Angle")}
        type="number"
        min={-360}
        max={360}
        step={1}
        value={text}
        disabled={!set.enabled}
        onChange={e => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur()
        }}
      />
    </label>
  )
}

// 複数を選んでいるときに出す物: 選んだ物の全体を囲む点線の枠（縁を押してドラッグすれば、選んだ物を一緒に動かす）と、
// そばに立つバー（全部に一度に効く見た目の入力Formと「揃える」。大きさ・回す・角度は出さない）
export function GroupSelection({ rect, subjects }: { rect: Rect; subjects: readonly StyleSubject[] }) {
  const t = useMessages(kit)
  const hasTools = showsGroupBar(subjects.map(s => s.item))
  const aligns = useCommand(SLIDE_ALIGN_SELECTED.id).shown
  return (
    <>
      <div className={styles.group} style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}>
        {(["top", "right", "bottom", "left"] as const).map(side => (
          <div key={side} className={styles.groupEdge} data-group-edge={side} />
        ))}
      </div>
      {(hasTools || aligns) && (
        <StandBar anchor={subjects.map(s => s.id)} align="end" label={t("Change on slide")} data-bar>
          <StyleFields subjects={subjects} />
          {hasTools && aligns && <StandBarDivider />}
          <AlignMenu />
        </StandBar>
      )}
    </>
  )
}

// 点が多い自由な線は、このくらいの数に間引いてつまみを出す（始めと終わりは必ず出す）
const MAX_HANDLES = 40

// 選んだ線の点のつまみ（丸。枠の 8 つのつまみとは別）。ドラッグで点を動かす（動かす操作は SlideLayer が受ける）
function PointHandles({ item }: { item: SelectedItem }) {
  const catalog = useCoreCatalog()
  const { points } = handlePointsOf(item.kind, { props: item.props, size: item.rect, catalog })
  if (points.length === 0) return null
  const on = pointsOnPaper(item.rect, item.rotation, points)
  const every = Math.ceil(on.length / MAX_HANDLES)
  return (
    <>
      {on.map((p, index) =>
        index % every === 0 || index === on.length - 1 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: 線の点には id が無く、並びの番号が点の名前
          <div key={index} className={styles.point} data-point={index} style={{ left: p.x, top: p.y }} />
        ) : null,
      )}
    </>
  )
}
