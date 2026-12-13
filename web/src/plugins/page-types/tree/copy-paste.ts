// ツリーの節のコピー・切り取り・貼り付けのコマンド。写し（clip.ts）は、コピーと切り取りで土台のクリップボード（種類 node）に書き、土台が matomezuクリップ置き場と
// OS のクリップボードに置く（ほかのツリーのページにも貼れる）。貼るのは、選んでいる節の最後の子（Tab で子を足すのと同じ所。中央の木の根なら子の少ない側）で、貼った節を選ぶ。
// 右クリックのメニューの貼り付けは matomezuクリップ置き場の物を、キーの貼り付けは OS のクリップボードの物を貼る（ブラウザは、メニューからは OS のクリップボードの独自の形式を読ませない）。
// ほかの常駐の写しはトーストで断る。編集の道具の間で、その場の編集中でないときだけ（その場の編集中は、入力Form のコピーと貼り付けを塞がない）
import {
  type CommandContext,
  NO_CLIP_DATA,
  NO_CLIP_EVENT,
  NOT_EDITING,
  OTHER_HOST,
  OTHER_VERSION,
} from "../../../plugin-api"
import { NODE_ADD, NODE_REMOVE } from "./actions"
import { clipOfData, clipText, nodeClipOf } from "./clip"
import { addNodesTo, childSelected, editingTree, removeSelected, treeAt } from "./commands"
import { keyPlus, selectedIn } from "./edit"
import { kit } from "./kit"
import type { NewNode } from "./node"
import { TREE_KEY_SCOPE } from "./tree"

// クリップボードに書く写しの種類
const CLIP_KIND = "node"

type Ops = Parameters<(typeof NODE_PASTE)["run"]>[1]

// その場の編集中でなく、ツリーを開いている
const treeReady = (ctx: CommandContext) => editingTree(ctx) && ctx.stage.editing === NOT_EDITING && treeAt(ctx) !== null

// 選んでいる節（何も選んでいなければ根）の写し
function selectedClip(ctx: CommandContext): NewNode | null {
  const tree = treeAt(ctx)
  return tree ? nodeClipOf(tree.root, selectedIn(tree.root, ctx.stage.selection)) : null
}

// matomezuクリップ置き場の物（無ければ null。自分のコマンドが書いた物か、確かめてから置いた物）
function clipIn(ctx: CommandContext): NewNode | null {
  const clip = ctx.windowClip(CLIP_KIND)
  return clip === NO_CLIP_DATA ? null : (clip as NewNode)
}

// 写し clip を、選んでいる節の最後の子として貼り、貼った節を選ぶ
function pasteClip(ctx: CommandContext, a: Ops, clip: NewNode): void {
  const tree = treeAt(ctx)
  if (!tree) return
  const plus = keyPlus(tree.root, tree.grow, selectedIn(tree.root, ctx.stage.selection), "child")
  if (!plus) return
  const node = plus.towards ? { ...clip, side: plus.towards } : clip
  const args = { parent: plus.parent, ...(plus.index === undefined ? {} : { index: plus.index }), nodes: [node] }
  addNodesTo(ctx, a, tree, args, added => a.select([added]))
}

// 選んでいる節（根も）を子孫ごと写す。ブックは変えない
export const NODE_COPY = kit.defineCommand({
  id: "node-copy",
  title: "Copy",
  clipboard: "copy",
  run: (ctx, a) => {
    const clip = selectedClip(ctx)
    if (clip) a.clipboard.write(CLIP_KIND, clip, clipText(clip))
  },
  when: treeReady,
})

// 写してから子孫ごと消す（消すアクション 1 つ。履歴は 1 段）。消したら、前の兄弟（無ければ親）を選ぶ。根は切り取れない
export const NODE_CUT = kit.defineCommand({
  id: "node-cut",
  performs: [NODE_REMOVE.id],
  permissionScope: "opened-page",
  title: "Cut",
  clipboard: "cut",
  run: (ctx, a) => {
    const tree = treeAt(ctx)
    const clip = selectedClip(ctx)
    if (tree && clip && removeSelected(ctx, a, tree)) a.clipboard.write(CLIP_KIND, clip, clipText(clip))
  },
  when: childSelected,
})

// matomezuクリップ置き場の物を貼る（節の右クリックのメニュー。キーの貼り付けのキーを添える）。置き場が空なら押せない
export const NODE_PASTE = kit.defineCommand({
  id: "node-paste",
  performs: [NODE_ADD.id],
  permissionScope: "opened-page",
  title: "Paste",
  keyLabelFrom: kit.name("node-paste-clipboard"),
  run: (ctx, a) => {
    const clip = clipIn(ctx)
    if (clip) pasteClip(ctx, a, clip)
  },
  when: treeReady,
  enabled: ctx => clipIn(ctx) !== null,
})

// OS のクリップボードから貼る（キー）。ツリーの写しなら、確かめて matomezuクリップ置き場にも置いて貼る。ほかの常駐の写しはトーストで断る。
// クリップボードのイベントの外で呼ばれたら（イベントを起こさないキーに替えたときなど）、matomezuクリップ置き場の物を貼る
export const NODE_PASTE_CLIPBOARD = kit.defineCommand({
  id: "node-paste-clipboard",
  performs: [NODE_ADD.id],
  permissionScope: "opened-page",
  title: "Paste",
  clipboard: "paste",
  run: (ctx, a) => {
    const data = a.clipboard.read(CLIP_KIND)
    if (data === OTHER_HOST) {
      a.showToast({ kind: "warn", message: kit.message("It was copied in another matomezu") })
      return
    }
    if (data === OTHER_VERSION) {
      a.showToast({ kind: "warn", message: kit.message("The plugins were updated, so this copy cannot be pasted") })
      return
    }
    if (data === NO_CLIP_EVENT) {
      const clip = clipIn(ctx)
      if (clip) pasteClip(ctx, a, clip)
      return
    }
    const clip = data === NO_CLIP_DATA ? null : clipOfData(data)
    if (!clip) return
    a.clipboard.keep(CLIP_KIND, clip)
    pasteClip(ctx, a, clip)
  },
  when: treeReady,
})

export const COPY_PASTE_KEYS = [
  kit.defineKey({ id: "node-copy-mod-c", key: "Mod+C", command: NODE_COPY.id, scope: TREE_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-cut-mod-x", key: "Mod+X", command: NODE_CUT.id, scope: TREE_KEY_SCOPE.id }),
  kit.defineKey({ id: "node-paste-mod-v", key: "Mod+V", command: NODE_PASTE_CLIPBOARD.id, scope: TREE_KEY_SCOPE.id }),
]
