// 外から落としたファイルを、スクラップにして置く: ファイルからページを作れるプレゼンテーション（ビューの定義の拡張ポイント pageFromFile。画像のページなど）の言う形で、
// ファイルをアセットの置き場に置いてページを作り（中身が同じページが開ける所に在れば、作らずにそれを使う）、そのページ全体のスクラップを、開いているページのスクラップフレームのアイテムで、
// 落とした所に置く（大きさはスクラップトレイから置くのと同じく、紙の半分に収める）。どこに置くかは、落とされたビュー（紙・slide のレイヤー）が決める。
// ファイルが何枚でも、1 枚ずつ作って、落とした所から右へ並べて置く

import { type DragEvent, useEffect, useRef } from "react"
import type { CommandId } from "../../../core/catalog"
import type { Point } from "../../../core/geom"
import type { ItemPage } from "../../../core/placed"
import { NO_PAGE, NO_PAPER } from "../../../core/stage"
import { useT } from "../../../ui/i18n"
import { useCatalog } from "../../../ui/store-context"
import { useActions, useFilePaste, usePage } from "../../../ui/view-hooks"
import { NO_ASSET, useFileAsset, usePageFromAsset } from "../assets/file-asset"
import { kit } from "../kit"
import { paperSize } from "../place/grow"
import { useCanPlace } from "../toolbox/use-can-place"
import { useScrapFrame } from "./ScrapTray"
import { type Scrap, scrapSize, scrapToPlace, wholeScrapOf } from "./scrap"

// 何枚も落としたときの、並べたスクラップの間（紙の px）
const DROP_GAP = 8

// 落としたか貼ったファイル 1 枚から作ったスクラップを置くこと: 開いていたページ page に、アイテム item で項目 props を、ビューが測った所 at から右へ shift（紙の px。前に置いた物の幅とすき間の和）ずらして置く。
// at が NO_PAPER なら（貼ったときに、ポインタが紙の上に無い）、置く所は置くコマンドが決める
export interface FileDrop {
  page: string
  item: string
  props: Scrap
  at: Point | typeof NO_PAPER
  shift: number
}

// ファイルを受けるビュー（紙・slide のレイヤー）が使う、落としたファイルの口。atOf は落とした所を、ビューが自分の測り方で読む（紙の外なら NO_PAPER で、置かない）
export function useFileDrop(
  atOf: (e: DragEvent<HTMLElement>) => Point | typeof NO_PAPER,
  place: (drop: FileDrop) => void,
): { onDragOver(e: DragEvent<HTMLElement>): void; onDrop(e: DragEvent<HTMLElement>): void } {
  const files = useFilePlace(place)
  const takes = (e: DragEvent<HTMLElement>) => files.ready && e.dataTransfer.types.includes("Files")
  return {
    onDragOver: e => {
      if (!takes(e)) return
      e.preventDefault()
      e.stopPropagation() // 重なったビュー（紙の上のslide のレイヤーなど）は、上の物だけが受ける
      e.dataTransfer.dropEffect = "copy"
    },
    onDrop: e => {
      if (!takes(e)) return
      e.preventDefault()
      e.stopPropagation()
      const at = atOf(e)
      if (at !== NO_PAPER) files.placeFiles([...e.dataTransfer.files], at)
    },
  }
}

// 同じく、貼り付けのコマンド command（Ctrl+V）で貼ったファイルの口。atOf は、窓の中で最後にポインタが在った所 pointer から貼る所を、ビューが読む
// （紙の上でなければ NO_PAPER。ポインタが窓の中を動いていなくても NO_PAPER で、どちらも置く所は置くコマンドが決める）
export function useFilePasteAt(
  command: CommandId,
  atOf: (pointer: { clientX: number; clientY: number }) => Point | typeof NO_PAPER,
  place: (drop: FileDrop) => void,
): void {
  const files = useFilePlace(place)
  const last = useRef<{ clientX: number; clientY: number } | null>(null)
  useEffect(() => {
    const move = (e: PointerEvent) => {
      last.current = { clientX: e.clientX, clientY: e.clientY }
    }
    document.addEventListener("pointermove", move, { capture: true })
    return () => document.removeEventListener("pointermove", move, { capture: true })
  }, [])
  useFilePaste(command, pasted => {
    if (files.ready) files.placeFiles(pasted, last.current ? atOf(last.current) : NO_PAPER)
  })
}

// ファイルを 1 枚ずつページにし（作るか在る物を使う）、そのスクラップを place で置く芯。ready は、開いているページにスクラップを置けるか
function useFilePlace(place: (drop: FileDrop) => void): {
  ready: boolean
  placeFiles(files: readonly File[], at: Point | typeof NO_PAPER): void
} {
  const catalog = useCatalog().core
  const frame = useScrapFrame()
  const canPlace = useCanPlace()
  const shown = usePage()
  const { withContentsOf } = useActions()
  const text = useT()
  const files = useFileAsset()
  const pageFrom = usePageFromAsset()

  // ページ ids の中身を一時に持って、pick で読んだ物（持っていれば今）
  const withContents = <R,>(ids: readonly string[], pick: (pageOf: (id: string) => ItemPage | typeof NO_PAGE) => R) =>
    new Promise<R>(done => withContentsOf(ids, pageOf => done(pick(pageOf))))

  // ファイル 1 枚から、ページを作るか在る物を使う。そのページの id（できなければ訳を知らせて NO_PAGE）
  const pageOf = async (file: File): Promise<string | typeof NO_PAGE> => {
    const maker = files.makerOf(file.type)
    if (!maker) {
      files.refuse(file, kit.message("It is not a kind of file that can be placed"))
      return NO_PAGE
    }
    const put = await files.put(file, maker)
    if (put === NO_ASSET) return NO_PAGE
    const got = await pageFrom(
      put,
      maker,
      maker.page(file.name, put, key => text(key)),
    )
    if (got !== NO_PAGE) return got.page
    files.refuse(file, kit.message("It could not be made"))
    return NO_PAGE
  }

  return {
    ready: frame !== null && canPlace && shown !== NO_PAGE,
    placeFiles: (dropped, at) => {
      if (frame === null || shown === NO_PAGE) return
      const page = shown.id
      const paper = paperSize(catalog, shown)
      void (async () => {
        let shift = 0
        for (const file of dropped) {
          const made = await pageOf(file)
          if (made === NO_PAGE) continue
          // 作ったページは窓が中身を持たない所に入ることがあるので、スクラップを組むために中身を一時に持つ
          const opened = await withContents([made], pageOf => pageOf(made))
          if (opened === NO_PAGE) continue
          const props = scrapToPlace(wholeScrapOf(catalog, made, opened), paper)
          place({ page, item: frame, props, at, shift })
          shift += scrapSize(props).w + DROP_GAP
        }
      })()
    },
  }
}
