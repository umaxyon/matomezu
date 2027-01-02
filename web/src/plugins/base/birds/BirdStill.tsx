// 止まった鳥 1 羽の絵（正面・左・右）。線と面の絵（still.json）を配色で塗って描き、その絵の無い種類と、
// その絵が読めないとき（形が合わない・配れない窓も）は、歩く絵のシートの同じ向きのコマを描く。描けるまでは同じ大きさの空白で、印刷を待たせる
import { type ReactNode, useId, useState } from "react"
import { useCatalog } from "../../../ui/store-context"
import { NO_PLUGIN_FILE, usePluginFileLoading } from "../assets/hooks"
import type { Facing } from "../utils/facing"
import { usePrintHold } from "../utils/print-hold"
import { BIRD_PICTURE_FILES, type Bird, type BirdKind, birdColors, birdKindOf } from "./kinds"
import { COLUMNS, FACING_FRAMES, FRAME, SHEET_SIZE, SOURCE } from "./sheets"
import { faceFill, parseStills, STILL_BOX, type Stills } from "./still"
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
  const read = usePluginFileLoading(kind.plugin, `${kind.data.dir}/${BIRD_PICTURE_FILES.still}`, parseStills)
  usePrintHold(read === NO_PLUGIN_FILE || read.kind !== "loading")
  if (read === NO_PLUGIN_FILE || read.kind === "failed") return <SheetStill {...props} />
  if (read.kind === "loading") return <Frame size={props.size} />
  const still = (read.value as Stills)[props.facing]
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

function SheetStill({ bird, palette, facing, size }: StillProps) {
  const sheet = useBirdSheet(bird, palette)
  const [shown, setShown] = useState<string>()
  usePrintHold(sheet !== null && shown === sheet.url)
  const frame = FACING_FRAMES[facing]
  // シートの 1px は素材の factor px で、素材を shift だけ右下へずらして縮めてある
  const side = SHEET_SIZE * SOURCE.factor
  const at = (n: number) => -n * FRAME * SOURCE.factor - SOURCE.shift
  return (
    <Frame size={size}>
      {sheet && (
        <image
          href={sheet.url}
          x={at(frame % COLUMNS)}
          y={at(Math.floor(frame / COLUMNS))}
          width={side}
          height={side}
          onLoad={() => setShown(sheet.url)}
          onError={() => setShown(sheet.url)}
        />
      )}
    </Frame>
  )
}
