// 止まった鳥 1 羽の絵（正面・左・右）。線と面の絵（still.json）を配色で塗って描き、その絵の無い種類と、
// ファイルを配れない窓では、歩く絵のシートの同じ向きのコマを描く。描けるまでは同じ大きさの空白で、印刷を待たせる
import { type ReactNode, useId } from "react"
import { useCatalog } from "../../../ui/store-context"
import { NO_PLUGIN_FILE, NOT_LOADED, useLoadedPluginFile } from "../assets/hooks"
import type { Facing } from "../utils/facing"
import { usePrintHold } from "../utils/print-hold"
import { BIRD_PICTURE_FILES, type Bird, type BirdKind, birdColors, birdKindOf } from "./kinds"
import { COLUMNS, FRAME, SHEET_SIZE } from "./sheets"
import { faceFill, parseStills, STILL_BOX } from "./still"
import { useBirdSheet } from "./use-bird-sheet"

interface StillProps {
  bird: Bird // 鳥の種類の値 id（機能台帳に無ければつなぎどり）
  palette?: string | undefined // 配色の値 id（無ければ鳥の元の配色）
  facing: Facing
  size: { w: number; h: number } // 描く大きさ（px。縦横の比を保たずに伸ばす）
}

export function BirdStill(props: StillProps) {
  const kind = birdKindOf(useCatalog().core, props.bird)
  return kind.data.still ? <LineStill {...props} kind={kind} /> : <SheetStill {...props} />
}

function Frame({ size, children }: Pick<StillProps, "size"> & { children?: ReactNode }) {
  const { x, y, w, h } = STILL_BOX
  return (
    <svg viewBox={`${x} ${y} ${w} ${h}`} width={size.w} height={size.h} preserveAspectRatio="none" aria-hidden="true">
      {children}
    </svg>
  )
}

function LineStill({ kind, ...props }: StillProps & { kind: BirdKind }) {
  const catalog = useCatalog().core
  const clip = useId()
  const stills = useLoadedPluginFile(kind.plugin, `${kind.data.dir}/${BIRD_PICTURE_FILES.still}`, parseStills)
  usePrintHold(stills !== NOT_LOADED)
  if (stills === NO_PLUGIN_FILE) return <SheetStill {...props} />
  if (stills === NOT_LOADED) return <Frame size={props.size} />
  const still = stills[props.facing]
  const colors = birdColors(catalog, props.bird, props.palette)
  return (
    <Frame size={props.size}>
      <clipPath id={clip}>
        <path d={still.outline} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        {still.faces.map((face, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 面は絵の描く順の並びで、並べ替えない
          <path key={i} d={face.d} fill={faceFill(face, colors)} />
        ))}
      </g>
    </Frame>
  )
}

// シートの中のコマの番号と、シートの 1px が素材の何 px か（scripts/birds.ts は、素材を 1px ずらして 1/3 に縮める）
const SHEET_FRAMES: Record<Facing, number> = { front: 4, left: 5, right: 6 }
const SHEET_SCALE = 3
const SHEET_SHIFT = 1

function SheetStill({ bird, palette, facing, size }: StillProps) {
  const sheet = useBirdSheet(bird, palette)
  usePrintHold(sheet !== null)
  const frame = SHEET_FRAMES[facing]
  const side = SHEET_SIZE * SHEET_SCALE
  return (
    <Frame size={size}>
      {sheet && (
        <image
          href={sheet.url}
          x={-(frame % COLUMNS) * FRAME * SHEET_SCALE - SHEET_SHIFT}
          y={-Math.floor(frame / COLUMNS) * FRAME * SHEET_SCALE - SHEET_SHIFT}
          width={side}
          height={side}
        />
      )}
    </Frame>
  )
}
