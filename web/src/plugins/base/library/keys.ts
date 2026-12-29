// 書庫の画面のキーとキーの範囲: キーは、書庫の画面（LibraryView）の中に焦点がある間だけ効く（キーの範囲 library。矢印・F2・Delete は、ツリーの中 library-tree と、中身の一覧の中 library-contents。
// 行の外（余白）に焦点がある間は、矢印だけが効く（library-tree-around・library-contents-around）。
// F2・Delete をツリーと重ならない範囲に置くのは、ツリーで止められたキーが外の範囲へ落ちて、中身の一覧で選んでいる別の行に効かないように）。

import { kit } from "../kit"
import { LIBRARY_REDO, LIBRARY_UNDO } from "./commands"
import { LIBRARY_ENTRY_COPY, LIBRARY_ENTRY_PASTE_CLIPBOARD } from "./entry-clip"
import { LIBRARY_ENTRY_RENAME, LIBRARY_ENTRY_TRASH } from "./entry-commands"
import { LIBRARY_ENTRY_OPEN, LIBRARY_ENTRY_OPEN_SPLIT } from "./open-commands"
import {
  LIBRARY_PICK_MOVE,
  LIBRARY_TREE_FOLD_OR_PARENT,
  LIBRARY_TREE_MOVE,
  LIBRARY_TREE_UNFOLD_OR_NEXT,
} from "./tree-arrows"

// 書庫の画面の中に焦点がある間のキーの範囲（LibraryView の根の要素が名乗る）
export const LIBRARY_SCOPE = kit.name("library")
export const LIBRARY_KEY_SCOPE = kit.defineKeyScope({ id: "library", title: "Library", commandsFrom: "screen" })

// ツリーの中・中身の一覧の中に焦点がある間のキーの範囲（矢印キー。ツリーは LibraryTreeRow の行、中身の一覧は RowTable の usePickRows が名乗る）
export const LIBRARY_TREE_SCOPE = kit.name("library-tree")
export const LIBRARY_TREE_KEY_SCOPE = kit.defineKeyScope({
  id: "library-tree",
  title: "Library tree",
  commandsFrom: "screen",
})
export const LIBRARY_CONTENTS_SCOPE = kit.name("library-contents")
export const LIBRARY_CONTENTS_KEY_SCOPE = kit.defineKeyScope({
  id: "library-contents",
  title: "Library contents",
  commandsFrom: "screen",
})

// ツリー・中身の一覧の、行の外（余白）に焦点がある間のキーの範囲（矢印キーだけ。ツリーは LibraryTree、中身の一覧は RowTable の usePickRows が名乗る）。
// 矢印で移った行へ LibraryView が焦点を移すので、そのあとは行の範囲のキー（Enter・F2・Delete）も効く
export const LIBRARY_TREE_AROUND_SCOPE = kit.name("library-tree-around")
export const LIBRARY_TREE_AROUND_KEY_SCOPE = kit.defineKeyScope({
  id: "library-tree-around",
  title: "Library tree (outside the rows)",
  commandsFrom: "screen",
})
export const LIBRARY_CONTENTS_AROUND_SCOPE = kit.name("library-contents-around")
export const LIBRARY_CONTENTS_AROUND_KEY_SCOPE = kit.defineKeyScope({
  id: "library-contents-around",
  title: "Library contents (outside the rows)",
  commandsFrom: "screen",
})

// 検索の結果の中に焦点がある間のキーの範囲（Enter。FoundView の行が名乗る）
export const LIBRARY_FOUND_SCOPE = kit.name("library-found")
export const LIBRARY_FOUND_KEY_SCOPE = kit.defineKeyScope({
  id: "library-found",
  title: "Library search results",
  commandsFrom: "screen",
})

export const LIBRARY_KEYS = [
  kit.defineKey({
    id: "library-tree-rename-f2",
    title: "Rename",
    key: "F2",
    command: LIBRARY_ENTRY_RENAME.id,
    args: { at: "tree" },
    scope: LIBRARY_TREE_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-trash-delete",
    title: "Move to trash",
    key: "Delete",
    command: LIBRARY_ENTRY_TRASH.id,
    args: { at: "tree" },
    scope: LIBRARY_TREE_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-up",
    title: "Row above",
    key: "ArrowUp",
    command: LIBRARY_TREE_MOVE.id,
    args: { to: "up" },
    scope: LIBRARY_TREE_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-down",
    title: "Row below",
    key: "ArrowDown",
    command: LIBRARY_TREE_MOVE.id,
    args: { to: "down" },
    scope: LIBRARY_TREE_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-left",
    key: "ArrowLeft",
    command: LIBRARY_TREE_FOLD_OR_PARENT.id,
    scope: LIBRARY_TREE_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-right",
    key: "ArrowRight",
    command: LIBRARY_TREE_UNFOLD_OR_NEXT.id,
    scope: LIBRARY_TREE_SCOPE,
  }),
  kit.defineKey({
    id: "library-pick-previous",
    title: "Previous",
    key: "ArrowLeft",
    command: LIBRARY_PICK_MOVE.id,
    args: { to: "previous" },
    scope: LIBRARY_CONTENTS_SCOPE,
  }),
  kit.defineKey({
    id: "library-pick-next",
    title: "Next",
    key: "ArrowRight",
    command: LIBRARY_PICK_MOVE.id,
    args: { to: "next" },
    scope: LIBRARY_CONTENTS_SCOPE,
  }),
  kit.defineKey({
    id: "library-pick-up",
    title: "Row above",
    key: "ArrowUp",
    command: LIBRARY_PICK_MOVE.id,
    args: { to: "up" },
    scope: LIBRARY_CONTENTS_SCOPE,
  }),
  kit.defineKey({
    id: "library-pick-down",
    title: "Row below",
    key: "ArrowDown",
    command: LIBRARY_PICK_MOVE.id,
    args: { to: "down" },
    scope: LIBRARY_CONTENTS_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-around-up",
    title: "Row above",
    key: "ArrowUp",
    command: LIBRARY_TREE_MOVE.id,
    args: { to: "up" },
    scope: LIBRARY_TREE_AROUND_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-around-down",
    title: "Row below",
    key: "ArrowDown",
    command: LIBRARY_TREE_MOVE.id,
    args: { to: "down" },
    scope: LIBRARY_TREE_AROUND_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-around-left",
    key: "ArrowLeft",
    command: LIBRARY_TREE_FOLD_OR_PARENT.id,
    scope: LIBRARY_TREE_AROUND_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-around-right",
    key: "ArrowRight",
    command: LIBRARY_TREE_UNFOLD_OR_NEXT.id,
    scope: LIBRARY_TREE_AROUND_SCOPE,
  }),
  kit.defineKey({
    id: "library-pick-around-previous",
    title: "Previous",
    key: "ArrowLeft",
    command: LIBRARY_PICK_MOVE.id,
    args: { to: "previous" },
    scope: LIBRARY_CONTENTS_AROUND_SCOPE,
  }),
  kit.defineKey({
    id: "library-pick-around-next",
    title: "Next",
    key: "ArrowRight",
    command: LIBRARY_PICK_MOVE.id,
    args: { to: "next" },
    scope: LIBRARY_CONTENTS_AROUND_SCOPE,
  }),
  kit.defineKey({
    id: "library-pick-around-up",
    title: "Row above",
    key: "ArrowUp",
    command: LIBRARY_PICK_MOVE.id,
    args: { to: "up" },
    scope: LIBRARY_CONTENTS_AROUND_SCOPE,
  }),
  kit.defineKey({
    id: "library-pick-around-down",
    title: "Row below",
    key: "ArrowDown",
    command: LIBRARY_PICK_MOVE.id,
    args: { to: "down" },
    scope: LIBRARY_CONTENTS_AROUND_SCOPE,
  }),
  // 行のボタンが自分で範囲を名乗るので、焦点のある行の上の Enter が効く（中身の一覧は選んでいる行、ツリーと検索の結果はツリーで今いる行）
  kit.defineKey({
    id: "library-entry-open-enter",
    title: "Open",
    key: "Enter",
    command: LIBRARY_ENTRY_OPEN.id,
    args: undefined,
    scope: LIBRARY_CONTENTS_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-open-enter",
    title: "Open",
    key: "Enter",
    command: LIBRARY_ENTRY_OPEN.id,
    args: { at: "tree" },
    scope: LIBRARY_TREE_SCOPE,
  }),
  kit.defineKey({
    id: "library-found-open-enter",
    title: "Open",
    key: "Enter",
    command: LIBRARY_ENTRY_OPEN.id,
    args: { at: "found" },
    scope: LIBRARY_FOUND_SCOPE,
  }),
  kit.defineKey({
    id: "library-entry-open-split-mod-enter",
    title: "Open split",
    key: "Mod+Enter",
    command: LIBRARY_ENTRY_OPEN_SPLIT.id,
    args: undefined,
    scope: LIBRARY_CONTENTS_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-open-split-mod-enter",
    title: "Open split",
    key: "Mod+Enter",
    command: LIBRARY_ENTRY_OPEN_SPLIT.id,
    args: { at: "tree" },
    scope: LIBRARY_TREE_SCOPE,
  }),
  kit.defineKey({
    id: "library-found-open-split-mod-enter",
    title: "Open split",
    key: "Mod+Enter",
    command: LIBRARY_ENTRY_OPEN_SPLIT.id,
    args: { at: "found" },
    scope: LIBRARY_FOUND_SCOPE,
  }),
  kit.defineKey({ id: "library-undo-mod-z", key: "Mod+Z", command: LIBRARY_UNDO.id, scope: LIBRARY_SCOPE }),
  kit.defineKey({ id: "library-redo-mod-shift-z", key: "Mod+Shift+Z", command: LIBRARY_REDO.id, scope: LIBRARY_SCOPE }),
  kit.defineKey({ id: "library-redo-mod-y", key: "Mod+Y", command: LIBRARY_REDO.id, scope: LIBRARY_SCOPE }),
  kit.defineKey({
    id: "library-entry-rename-f2",
    title: "Rename",
    key: "F2",
    command: LIBRARY_ENTRY_RENAME.id,
    args: undefined,
    scope: LIBRARY_CONTENTS_SCOPE,
  }),
  kit.defineKey({
    id: "library-entry-trash-delete",
    title: "Move to trash",
    key: "Delete",
    command: LIBRARY_ENTRY_TRASH.id,
    args: undefined,
    scope: LIBRARY_CONTENTS_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-copy-mod-c",
    title: "Copy",
    key: "Mod+C",
    command: LIBRARY_ENTRY_COPY.id,
    args: { at: "tree" },
    scope: LIBRARY_TREE_SCOPE,
  }),
  kit.defineKey({
    id: "library-tree-paste-mod-v",
    title: "Paste",
    key: "Mod+V",
    command: LIBRARY_ENTRY_PASTE_CLIPBOARD.id,
    args: { at: "tree" },
    scope: LIBRARY_TREE_SCOPE,
  }),
  kit.defineKey({
    id: "library-found-copy-mod-c",
    title: "Copy",
    key: "Mod+C",
    command: LIBRARY_ENTRY_COPY.id,
    args: { at: "found" },
    scope: LIBRARY_FOUND_SCOPE,
  }),
  kit.defineKey({
    id: "library-entry-copy-mod-c",
    title: "Copy",
    key: "Mod+C",
    command: LIBRARY_ENTRY_COPY.id,
    args: undefined,
    scope: LIBRARY_CONTENTS_SCOPE,
  }),
  kit.defineKey({
    id: "library-entry-paste-mod-v",
    title: "Paste",
    key: "Mod+V",
    command: LIBRARY_ENTRY_PASTE_CLIPBOARD.id,
    args: undefined,
    scope: LIBRARY_CONTENTS_SCOPE,
  }),
]
