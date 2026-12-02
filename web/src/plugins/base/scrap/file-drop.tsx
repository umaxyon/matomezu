// 外から落としたファイルを、スクラップにして置く: ファイルからページを作れるプレゼンテーション（ビューの定義の拡張ポイント pageFromFile。画像のページなど）の言う形で、
// ファイルをアセットの置き場に置いてページを作り（中身が同じページが開ける所に在れば、作らずにそれを使う）、そのページ全体のスクラップを、開いているページのスクラップフレームのアイテムで、
// 落とした所に置く（大きさはスクラップトレイから置くのと同じく、紙の半分に収める）。どこに置くかは、落とされたビュー（紙・slide のレイヤー）が決める。
// ファイルが何枚でも、1 枚ずつ作って、落とした所から右へ並べて置く

import { type DragEvent, useEffect, useRef } from "react"
import type { CommandId, MessageKey } from "../../../core/catalog"
import { freeTitle, titlesIn } from "../../../core/entries"
import { systemFolderOf } from "../../../core/folders-tree"
import type { Point } from "../../../core/geom"
import type { ItemPage } from "../../../core/placed"
import { NO_PAGE, NO_PAPER } from "../../../core/stage"
import { useT } from "../../../ui/i18n"
import { useCatalog, useInstance, useReadState, useUiCatalog } from "../../../ui/store-context"
import { useActions, useFilePaste, usePage } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { useReadNaming } from "../library/hooks"
import { PAGE_CREATE } from "../library/page-create"
import { paperSize } from "../place/grow"
import { useCanPlace } from "../toolbox/use-can-place"
import type { PageFromFile, PageFromFileDef, PutAsset } from "./page-from-file"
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

// 置き場に置いたアセット put から、ファイルからページを作るプレゼンテーション maker の形 made でページを作る。同じ物のページ（maker.same）がもうあれば作らずにそれを使う
// （窓が中身を持たないページからも、常駐に id を引いてもらい、その中身を一時に持って比べる）。名前は made.title で、フォルダに同じ名前があれば番号を付ける。
// ページの id と作ったか（作れなければ NO_PAGE。訳は知らせない。外から落としたファイルと、届いた郵便の画像の保存）
export function usePageFromAsset() {
  const read = useReadState()
  const { perform, withContentsOf } = useActions()
  const naming = useReadNaming()
  const instance = useInstance()
  return async (
    put: PutAsset,
    maker: PageFromFileDef,
    made: PageFromFile,
  ): Promise<{ page: string; made: boolean } | typeof NO_PAGE> => {
    const using = await instance.assetPages(put.asset)
    const same = await new Promise<string | undefined>(done =>
      withContentsOf(using, pageOf =>
        done(
          using.find(id => {
            const at = pageOf(id)
            return at !== NO_PAGE && at.type === maker.type && maker.same(at, put)
          }),
        ),
      ),
    )
    if (same !== undefined) return { page: same, made: false }
    const state = read()
    const into = Object.entries(state.folders).find(([, f]) => systemFolderOf(f) === maker.into)
    if (!into) return NO_PAGE
    const title = freeTitle(made.title, titlesIn(state, into[1], naming()))
    const done = perform(PAGE_CREATE.id, { type: maker.type, ...made, title, folder: into[0] })
    // 書庫が対象のアクションは常駐へ送ることがあるので、そのときは常駐の答えを待つ
    const finished = done.ok && "confirmed" in done ? await done.confirmed : done
    return finished.ok ? { page: finished.result.page, made: true } : NO_PAGE
  }
}

// 置き場に置けなかったとき
export const NO_ASSET = "none"

// ファイルからページを作れるプレゼンテーションを探し、ファイルをアセットの置き場に置く（外から落としたファイルを、スクラップにするとき・書庫に取り込むとき）。
// 置けなければ、訳をトーストで知らせて NO_ASSET
export function useFileAsset() {
  const views = useUiCatalog().presentationViews
  const instance = useInstance()
  const { showToast } = useActions()
  const text = useT()
  const refuse = (file: File, why: MessageKey, whyParams?: Readonly<Record<string, string>>) =>
    showToast({
      kind: "warn",
      message: kit.message("Could not take {name}"),
      params: { name: file.name || text(kit.message("The file")) },
      detail: { message: why, ...(whyParams ? { params: whyParams } : {}) },
    })
  return {
    makerOf: (type: string): PageFromFileDef | undefined =>
      [...views.values()].find(v => v.pageFromFile?.accepts(type))?.pageFromFile,
    refuse,
    put: async (file: File, maker: PageFromFileDef): Promise<PutAsset | typeof NO_ASSET> => {
      const put = await instance.putAsset(file).catch(() => null)
      if (put?.ok) return put
      refuse(file, put === null ? kit.message("The server could not take it") : maker.refusal(put.reason))
      return NO_ASSET
    },
  }
}
