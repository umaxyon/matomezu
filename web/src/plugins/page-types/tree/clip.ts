// 節の写し: 節を子孫ごと、id の無い入れ子（アクション node-add が受ける形）にした物。根を写すと、キャプションと色と子孫だけ運ぶ（子は本文を持たないので、本文は落とす）。
// 中央の木で伸びる向き（side）は落とし、貼る所で決め直す。OS のクリップボードには、キャプションの装飾を外した字を、子孫ほど字下げして並べた物を添える
import { plainText } from "../../base"
import { pathTo } from "./edit"
import { type NewNode, NewNodeSchema, type TreeNode, type TreeRoot } from "./node"

// 節 n（根も）の写し
function copied(n: TreeRoot | TreeNode): NewNode {
  const kids = (n.children ?? []).map(copied)
  return {
    caption: n.caption,
    ...("size" in n && n.size ? { size: n.size } : {}),
    ...(n.color ? { color: n.color } : {}),
    ...(kids.length > 0 ? { children: kids } : {}),
  }
}

// 木 root の節 id（根も）の写し（無い節なら null）
export function nodeClipOf(root: TreeRoot, id: string): NewNode | null {
  if (root.id === id) return copied(root)
  const node = pathTo(root, id)
    ?.at(-1)
    ?.children?.find(c => c.id === id)
  return node ? copied(node) : null
}

// 写しの字: 1 行に 1 つの節のキャプション（装飾を外し、行の中の改行は空白に）を、深さだけタブで字下げして並べる
export function clipText(clip: NewNode, depth = 0): string {
  const line = "\t".repeat(depth) + plainText(clip.caption, "rich").replace(/\n/g, " ")
  return [line, ...(clip.children ?? []).map(c => clipText(c, depth + 1))].join("\n")
}

// OS のクリップボードから読んだ物を、写しとして確かめる（形が違えば null）
export const clipOfData = (data: unknown): NewNode | null => NewNodeSchema.safeParse(data).data ?? null
