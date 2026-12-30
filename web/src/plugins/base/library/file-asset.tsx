// ファイルからページを作る口（外から落としたファイルをスクラップにするとき（scrap/file-drop.tsx）・書庫に取り込むとき（library/file-drop.tsx）・届いた郵便の画像を保存するとき（mail/SaveImages.tsx））:
// ファイルからページを作れるプレゼンテーション（assets/page-from-file.ts）を探してファイルをアセットの置き場に置くフックと、置いたアセットからページを作るフック

import type { MessageKey } from "../../../core/catalog"
import { freeTitle, titlesIn } from "../../../core/entry-titles"
import { NO_PAGE } from "../../../core/stage"
import { useT } from "../../../ui/i18n"
import { useInstance, useReadState, useUiCatalog } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import type { PageFromFile, PageFromFileDef, PutAsset } from "../assets/page-from-file"
import { kit } from "../kit"
import { useReadNaming } from "./hooks"
import { PAGE_CREATE } from "./page-create"
import { systemFolderIdOf } from "./system-folders"

// 置き場に置いたアセット put から、ファイルからページを作るプレゼンテーション maker の形 made でページを作る。同じ物のページ（maker.same）がもうあれば作らずにそれを使う
// （窓が中身を持たないページからも、常駐に id を引いてもらい、その中身を一時に持って比べる）。名前は made.title で、フォルダに同じ名前があれば番号を付ける。
// ページの id と作ったか（作れなければ、途中で投げられても NO_PAGE。訳は知らせない。外から落としたファイルと、届いた郵便の画像の保存）
export function usePageFromAsset() {
  const read = useReadState()
  const { perform, withContentsOf } = useActions()
  const naming = useReadNaming()
  const instance = useInstance()
  const make = async (
    put: PutAsset,
    maker: PageFromFileDef,
    made: PageFromFile,
  ): Promise<{ page: string; made: boolean } | typeof NO_PAGE> => {
    const using = await instance.assetPages(put.asset)
    const same = await new Promise<string | undefined>((done, failed) =>
      withContentsOf(using, pageOf => {
        try {
          done(
            using.find(id => {
              const at = pageOf(id)
              return at !== NO_PAGE && at.type === maker.type && maker.same(at, put)
            }),
          )
        } catch (e) {
          failed(e) // 投げたままにすると、待ちが終わらない
        }
      }),
    )
    if (same !== undefined) return { page: same, made: false }
    const state = read()
    const into = systemFolderIdOf(state.folders, maker.into)
    const folder = into === undefined ? undefined : state.folders[into]
    if (into === undefined || !folder) return NO_PAGE
    const title = freeTitle(made.title, titlesIn(state, folder, naming()))
    const done = perform(PAGE_CREATE.id, { type: maker.type, ...made, title, folder: into })
    // 書庫が対象のアクションは常駐へ送ることがあるので、そのときは常駐の答えを待つ
    const finished = done.ok && "confirmed" in done ? await done.confirmed : done
    return finished.ok ? { page: finished.result.page, made: true } : NO_PAGE
  }
  return (...args: Parameters<typeof make>) =>
    make(...args).catch((e: unknown): typeof NO_PAGE => {
      instance.log("could not make a page from a file", e)
      return NO_PAGE
    })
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
