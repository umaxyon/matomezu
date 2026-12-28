// 書庫の画面のプラグイン状態（描いているスクリーン 1 枚ごと。ツリーの幅と読めない物の知らせは窓ごと）
import { z } from "zod"
import { NO_STATE } from "../../../core/def/plugin-state"
import { HOME_ID } from "../../../core/folders"
import { kit } from "../kit"
import { workdesksOf } from "../participant/workdesks"
import type { Choosing } from "./choosing"
import { shownRowsOf } from "./shown-row-defs"
import { libraryShownFrom, libraryShownReadsOf } from "./shown-rows"
import { AT_FIRST, shownFolderOf, shownFoldersOf } from "./tree"
import { DEFAULT_TREE_WIDTH, TREE_MIN_WIDTH } from "./tree-width"

// 開いているフォルダの id（中身の一覧に中身を出しているフォルダ）。画面の場所に入り、替えるたびにブラウザの履歴に積む（値が無ければ書庫ホーム）
export const LIBRARY_FOLDER = kit.definePluginState({
  id: "library-folder",
  scope: "screen",
  schema: z.string().min(1),
  address: "push",
  default: HOME_ID,
})

// 選んでいる行の id（読み直すと消える。画面の場所には入れない）
export const LIBRARY_PICKED = kit.definePluginStateOf<string>()({ id: "library-picked", scope: "screen" })

// 検索の結果の枠で選んでいる行の id（Enter・Mod+Enter で開く物。作業履歴の行は、ツリーへ移らないので、ツリーで今いる行でなくこれで開く）。
// 言葉を変えると外す。読み直すと消える
export const LIBRARY_FOUND_PICKED = kit.definePluginStateOf<string>()({ id: "library-found-picked", scope: "screen" })

// 検索している言葉（「検索」を押したときの入力Formの中身。読み直すと消える。値が無ければ、検索していない）
export const LIBRARY_QUERY = kit.definePluginStateOf<string>()({ id: "library-query", scope: "screen" })

// 映す行の一覧（ShownRowsList）の行を押してフォルダの木で移った間も、中身の一覧に出したままにするシステムフォルダの id。
// 検索をやめる所とフォルダの中へ入る所でやめる。読み直すと消える。値が無ければ、開いているフォルダの中身を出す
export const LIBRARY_LIST_KEPT = kit.definePluginStateOf<string>()({ id: "library-list-kept", scope: "screen" })

// 参照エントリを置くために選んでいる間の物（choosing.ts の Choosing。値が無ければ、選んでいない。読み直すと消える。画面の場所には入れない）
export const LIBRARY_CHOOSING = kit.definePluginStateOf<Choosing>()({ id: "library-choosing", scope: "screen" })

// 中身の一覧が 1 行に並べている列の数（ビューが描いた後に測り、窓や中身が変わったら測り直す。値が無ければ 1 列と見る）。
// 中身の一覧の上下の矢印のコマンド library-pick-move が、列の数だけ前・後ろの行を選ぶ
export const LIBRARY_COLUMNS = kit.definePluginStateOf<number>()({ id: "library-columns", scope: "screen", default: 1 })

// ツリーで中を出しているフォルダの id（読み直すと消える。値が無ければ、書庫ホームだけ）
export const LIBRARY_UNFOLDED = kit.definePluginStateOf<readonly string[]>()({
  id: "library-unfolded",
  scope: "screen",
  default: AT_FIRST,
})

// ツリーの幅（px。窓ごとに 1 つで、書庫を見せるどのスクリーンでも同じ幅。画面の場所に入るが履歴には積まない。値が無ければ既定の幅）
export const LIBRARY_TREE_WIDTH = kit.definePluginState({
  id: "library-tree-width",
  scope: "window",
  schema: z.number().int().min(TREE_MIN_WIDTH),
  address: "replace",
  default: DEFAULT_TREE_WIDTH,
})

// 書庫の画面（LibraryView）の書庫アピアランス: 中身の一覧で開いているフォルダと、ツリーで中を出しているフォルダを見せている（作業机とその下の行は、実の物）。
// LibraryView を置くスクリーンの定義が、libraryAppearances で名指す
export const LIBRARY_APPEARANCE = kit.defineLibraryAppearance({
  id: "library",
  readsSubjects: libraryShownReadsOf,
  shownFolders: (folders, read, records, catalog) => {
    // 見せているフォルダは、作業机と映すバックヤードだけで決まり、映す行の中身は見ない。書庫に出さない物を指す行が混ざっても同じなので、除かない
    const shown = libraryShownFrom(catalog, workdesksOf(catalog, records, folders), shownRowsOf(catalog, records, []))
    const listed = read(LIBRARY_LIST_KEPT)
    const contents = shownFolderOf(folders, read(LIBRARY_FOLDER), listed === NO_STATE ? undefined : listed, shown)
    return shownFoldersOf(folders, contents, read(LIBRARY_UNFOLDED), shown)
  },
})

// 読めない物が移った・戻ったときの知らせを閉じたか（窓ごと。読み直すと消える。値が無ければ、まだ閉じていない）。描き直しても、閉じた知らせは出さない
export const NOTICE_CLOSED = "closed"
export const UNREADABLE_NOTICE_CLOSED = kit.definePluginStateOf<typeof NOTICE_CLOSED>()({
  id: "unreadable-notice-closed",
  scope: "window",
})

// ツリーで追うのを切ったか（検索の入力の横の ⇄ のボタンで入り切りする。窓ごと。読み直すと消える。値が無ければ追う）。
// 追う間は、書庫で選んだ行（選んでいなければ、開いているフォルダの行）と、ブックスクリーンで開いている物の行まで、ツリーを開き足す（reveal-opened.ts）
export const FOLLOW_OFF = "off"
export const LIBRARY_FOLLOW_OFF = kit.definePluginStateOf<typeof FOLLOW_OFF>()({
  id: "library-follow-off",
  scope: "window",
})
