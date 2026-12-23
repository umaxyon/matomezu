// サンプルのフォルダを書庫の画面で開いたときに、中身の代わりに出す物: 作例を、ページのタイプを見出しにして、サムネイル・名前・いつ使うかで並べる。
// 書庫のツリー・書庫の検索でタイプの行を選べば、そのタイプだけに絞る。作例の行を選ぶかサムネイルを押せば、その作例を大きく、見るだけに出し、
// 「書庫に写す」（example-copy-open）を置く。いつ使うかの横の「？」のボタンは、作例が AI の参考の図だと知らせる。
// 作例は書庫に無いページなので、ストアを引かずに描く（GivenPageScope。形が描くのに使うほかの作例も、作例のページとして読む）。サムネイルの絵は、一覧の見える所の NEAR_PX の内に入ってから描く
import { type ComponentType, memo, type ReactNode, type RefObject, useMemo, useRef, useState } from "react"
import { NO_PAGE } from "../../../core/book"
import type { MessageKey } from "../../../core/catalog"
import { pageType } from "../../../core/core-catalog"
import type { Size } from "../../../core/geom"
import type { Lang } from "../../../core/i18n/i18n"
import type { ItemPage } from "../../../core/placed"
import type { Page } from "../../../core/schema/page"
import type { PageLook } from "../../../core/used-pages"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { GivenPageScope } from "../../../ui/scope"
import { useCatalog, useMatomezuState, useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { useSystemFolderPicked } from "../library/folder-view"
import { LIBRARY_ENTRY_OPEN } from "../library/open-commands"
import { pageTypeIconOf } from "../pages/page-type-icon"
import { ScrapSheet } from "../scrap/ScrapView"
import { scrapSpaceOf } from "../scrap/scrap"
import { useAnchorsScroll } from "../stand/anchor-context"
import { HelpButton } from "../utils/HelpButton"
import { joinRefs } from "../utils/join-refs"
import { useCameNear } from "../utils/useCameNear"
import { useResize } from "../utils/useResize"
import { EXAMPLE_COPY_OPEN } from "./commands"
import styles from "./ExamplesView.module.css"
import { type Example, examplePage, examplesOf } from "./examples"
import { ALL_EXAMPLES, pickedExamplesOf } from "./examples-folder"
import { SAMPLE_LOOK_LANDMARK } from "./landmark"

// サムネイルの大きさ（px）
const THUMB_W = 240
const THUMB_H = 170
const NEAR_PX = 2 * THUMB_H

declare module "../../../core/catalog" {
  interface PresentationViewExtras {
    // 作例を見るだけに描くビュー: 作例を名乗るタイプのプレゼンテーションが、ページを絵に描かない（drawn: false）ときに書く。
    // 渡されたページだけから、中身の大きさで描く（サンプルの画面が測って、広さに収まるよう縮める）。書かなければ、タイプのアイコンと名前だけが出る
    exampleView?: ComponentType<{ page: ItemPage }>
  }
}

export function ExamplesView() {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const lang = useMatomezuState(s => s.lang)
  const picked = useSystemFolderPicked()
  const open = useCommand(LIBRARY_ENTRY_OPEN.id)
  const list = useRef<HTMLDivElement>(null)
  // 並びはスクロールするので、画面区画を名乗る（鳥ツールで囲んだ所が作例と一緒に動く）
  const scroll = useAnchorsScroll(kit.name("examples-list"))
  const listRef = useMemo(
    () =>
      joinRefs<HTMLDivElement>(el => {
        list.current = el
      }, scroll),
    [scroll],
  )
  const typeTitle = (key: MessageKey | undefined) => (key === undefined ? "" : t(key))
  const examples = examplesOf(catalog)
  const at = pickedExamplesOf(examples, picked)
  if (at !== ALL_EXAMPLES && "example" in at) return <ExampleLook example={at.example} lang={lang} />
  // タイプの行を選んでいれば、そのタイプだけ
  const shown = at === ALL_EXAMPLES ? examples : examples.filter(e => e.type === at.type)
  const types = [...new Set(shown.map(e => e.type))]
  return (
    <div ref={listRef} className={styles.list}>
      {types.map(type => (
        <section key={type}>
          <h3 className={styles.heading}>{typeTitle(catalog.pageTypes.get(type)?.title)}</h3>
          <TypeDescription type={type} />
          <ul className={styles.grid}>
            {shown
              .filter(e => e.type === type)
              .map(e => (
                <Thumb key={e.def.id} example={e} lang={lang} list={list} onOpen={id => open.run({ entry: id })} />
              ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

const Thumb = memo(function Thumb({
  example,
  lang,
  list,
  onOpen,
}: {
  example: Example
  lang: Lang
  list: RefObject<HTMLDivElement | null>
  onOpen: (id: string) => void
}) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const cell = useRef<HTMLLIElement>(null)
  const near = useCameNear(cell, list, NEAR_PX)
  const page = examplePage(catalog, example, lang)
  // 紙を置かないタイプ（マークダウンなど、文書が上から流れる）は、幅に合わせて上の部分を切り出す（全体は大きく見る所で見せる）
  const presentation = catalog.presentations.get(catalog.pageTypes.get(example.type)?.presentation ?? "")
  const from = presentation?.paper === false ? "top" : "whole"
  return (
    <li ref={cell} className={styles.cell}>
      <button
        type="button"
        className={styles.pick}
        data-example={example.def.id}
        onClick={() => onOpen(example.def.id)}
      >
        <span className={styles.thumb} style={{ width: THUMB_W, height: THUMB_H }}>
          {near && <Drawn page={page} lang={lang} width={THUMB_W} height={THUMB_H} from={from} />}
        </span>
        <span className={styles.name}>{page.title}</span>
      </button>
      <WhenToUse text={t(example.def.whenToUse)} name={page.title} />
    </li>
  )
})

// 作例を大きく、見るだけに出す: 名前とタイプと「書庫に写す」、ページ、いつ使うか
function ExampleLook({ example, lang }: { example: Example; lang: Lang }) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const copy = useCommand(EXAMPLE_COPY_OPEN.id, { example: example.def.id })
  const page = examplePage(catalog, example, lang)
  const area = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<Size>({ w: 0, h: 0 })
  useResize(area, setRoom)
  const landmark = useLandmarkRef<HTMLDivElement>(SAMPLE_LOOK_LANDMARK.id)
  const type = catalog.pageTypes.get(example.type)
  return (
    <div ref={landmark} className={styles.look} data-example-look={example.def.id}>
      <div className={styles.lookHead}>
        <span className={styles.lookName}>{page.title}</span>
        <span className={styles.lookType}>{type ? t(type.title) : ""}</span>
        {copy.shown && (
          <button
            type="button"
            className={styles.copy}
            disabled={!copy.enabled}
            onClick={() => copy.run({ example: example.def.id })}
          >
            {t("Copy to library")}
          </button>
        )}
      </div>
      <TypeDescription type={example.type} />
      <div ref={area} className={styles.lookPage}>
        {room.w > 0 && room.h > 0 && (
          <Drawn key={example.def.id} page={page} lang={lang} width={room.w} height={room.h} />
        )}
      </div>
      <WhenToUse text={t(example.def.whenToUse)} name={page.title} />
    </div>
  )
}

// ページのタイプ type が作例に添える説明（examplesDescription。無ければ出さない）
function TypeDescription({ type }: { type: string }) {
  const t = useMessages(kit)
  const description = useCatalog().core.pageTypes.get(type)?.examplesDescription
  return description === undefined ? null : <p className={styles.description}>{t(description)}</p>
}

// いつ使うかと、その横の「？」のボタン（押すと、作例が AI の参考の図だと出す）。name は作例の名前（ボタンの読み上げの名前）
function WhenToUse({ text, name }: { text: string; name: string }) {
  const t = useMessages(kit)
  return (
    <p className={styles.when}>
      <span>{text}</span>
      <HelpButton text={t("Sample diagrams that an AI refers to when it draws")} label={name} />
    </p>
  )
}

// ページ page を、見るだけに描く。from が whole なら幅 width・高さ height に収まる倍率で全体を、top なら幅に合わせた倍率で上から高さ height までを。
// 絵に描かないタイプ（プレゼンテーションの drawn: false）は、そのビューの exampleView でいつも全体を（拡大はしない）、無ければタイプのアイコンと名前だけを
function Drawn({
  page,
  lang,
  width,
  height,
  from = "whole",
}: {
  page: ItemPage
  lang: Lang
  width: number
  height: number
  from?: "whole" | "top"
}) {
  const catalog = useCatalog().core
  const ui = useUiCatalog()
  // 形が描くのに使うほかの作例（チャートのデータセットなど）は、その言語で組んだ作例のページとして読む。
  // 組んだページは id ごとに取っておき、読むたびに同じ物を返す（ストアの読みと同じに、変わらなければ同じ物でないと描き直しが止まらない）
  const look = useMemo<PageLook>(() => {
    const built = new Map<string, Page | typeof NO_PAGE>()
    return id => {
      const kept = built.get(id)
      if (kept !== undefined) return kept
      const example = examplesOf(catalog).find(e => e.def.id === id)
      const page = example ? (examplePage(catalog, example, lang) as unknown as Page) : NO_PAGE
      built.set(id, page)
      return page
    }
  }, [catalog, lang])
  const { presentation } = pageType(catalog, page.type)
  if (catalog.presentations.get(presentation)?.drawn === false) {
    const View = ui.presentationViews.get(presentation)?.exampleView
    if (!View) return <TypeMark type={page.type} />
    return (
      <FittedView page={page} look={look} width={width} height={height}>
        <PluginViewBoundary
          origin={{
            plugin: ui.presentationOwners.get(presentation) ?? presentation,
            kind: kit.name("example-view"),
            id: presentation,
          }}
        >
          <View page={page} />
        </PluginViewBoundary>
      </FittedView>
    )
  }
  const { size } = scrapSpaceOf(catalog, page)
  const fit = from === "top" ? width / size.w : Math.min(width / size.w, height / size.h)
  return (
    <span
      className={`${styles.fitted} ${styles.sheet}`}
      data-example-drawn
      style={{ width: size.w * fit, height: Math.min(size.h * fit, height) }}
    >
      <span className={styles.scaled} style={{ transform: `scale(${fit})` }}>
        <GivenPageScope page={page} zoom={fit} look={look}>
          <ScrapSheet page={page} size={size} />
        </GivenPageScope>
      </span>
    </span>
  )
}

// 中身の大きさで描く children を測り、幅 width・高さ height に収まらなければ縮める
function FittedView({
  page,
  look,
  width,
  height,
  children,
}: {
  page: ItemPage
  look: PageLook
  width: number
  height: number
  children: ReactNode
}) {
  const natural = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size>({ w: 0, h: 0 })
  useResize(natural, setSize)
  const fit = size.w > 0 && size.h > 0 ? Math.min(1, width / size.w, height / size.h) : 1
  return (
    <div className={styles.fitted} data-example-drawn style={{ width: size.w * fit, height: size.h * fit }}>
      <div ref={natural} className={`${styles.scaled} ${styles.natural}`} style={{ transform: `scale(${fit})` }}>
        <GivenPageScope page={page} zoom={fit} look={look}>
          {children}
        </GivenPageScope>
      </div>
    </div>
  )
}

// 描く物の無いタイプ type の、アイコンと名前
function TypeMark({ type }: { type: string }) {
  const t = useMessages(kit)
  const title = useCatalog().core.pageTypes.get(type)?.title
  const ui = useUiCatalog()
  return (
    <span className={styles.typeMark} data-example-type-mark>
      {pageTypeIconOf(ui, type)}
      <span>{title === undefined ? "" : t(title)}</span>
    </span>
  )
}
