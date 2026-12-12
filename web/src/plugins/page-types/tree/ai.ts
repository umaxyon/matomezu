// AI に見せる、木の描いた結果（read_page に添える。base の aiTruncated・aiBrokenWords・aiColors）: 文字が全部は出ない節と、語の途中で折り返した所と、節と線の描いた色。
// 節の大きさは w・h でなく選び方（size.ts）で決まるので、直すアクションは node-update で選び方を替える（根は node-update で替えられないので添えない）
import type { CoreCatalog, ItemPage } from "../../../plugin-api"
import {
  type AiBrokenWord,
  type AiColors,
  type AiTruncated,
  brokenWordsOf,
  ownedPiece,
  pageContext,
  presentationAiColors,
} from "../../base"
import { kit } from "./kit"
import { nodeCaptionTruncated, nodeSize, rootBox } from "./layout"
import { type TreeNode, treeRootOf } from "./node"
import { nodePaint } from "./paint"
import { NODE_SHAPE, type NodeShape } from "./shape"
import { NODE_SIZE, NODE_SIZES, type NodeSize, sizeRule } from "./size"

// 根の下の節の並び（深さ優先で、根に近い順）
const below = (node: { children?: TreeNode[] }): TreeNode[] => (node.children ?? []).flatMap(c => [c, ...below(c)])

// 最大で固定の選び方 size で切れるキャプション caption を全部出す選び方: 切れない、より広い最大で固定のうち一番狭い物。無ければ同じ幅で折り返す
function sizeShowingAll(caption: string, size: NodeSize): NodeSize {
  const chars = sizeRule(size).chars ?? 0
  const wider = NODE_SIZES.find(
    s => sizeRule(s).mode === "fixed" && (sizeRule(s).chars ?? 0) > chars && !nodeCaptionTruncated(caption, s),
  )
  return wider ?? (`wrap-${chars}` as NodeSize)
}

// キャプションが … で切れた節（根は、ページの選び方で測る）と、根の下の節は選び方を替えて直すアクション
export function treeAiTruncated(catalog: CoreCatalog, page: ItemPage): AiTruncated[] {
  const root = treeRootOf(page)
  if (!root) return []
  const size = pageContext(catalog, page).setting(NODE_SIZE) as NodeSize
  const fix = (n: TreeNode, own: NodeSize) => ({
    action: kit.name("node-update"),
    args: { node: n.id, size: sizeShowingAll(n.caption, own) },
  })
  return [
    ...(nodeCaptionTruncated(root.caption, size) ? [{ id: root.id, parts: [ownedPiece(root.id, "caption")] }] : []),
    ...below(root).flatMap(n =>
      nodeCaptionTruncated(n.caption, n.size ?? size)
        ? [{ id: n.id, parts: [ownedPiece(n.id, "caption")], fixes: [fix(n, n.size ?? size)] }]
        : [],
    ),
  ]
}

// 語の途中で折り返した節のキャプションと根の本文（根は、ページの選び方で測る。深さ優先で、根に近い順）
export function treeAiBrokenWords(catalog: CoreCatalog, page: ItemPage): AiBrokenWord[] {
  const root = treeRootOf(page)
  if (!root) return []
  const size = pageContext(catalog, page).setting(NODE_SIZE) as NodeSize
  const box = rootBox(root, size)
  return [
    ...brokenWordsOf(root.id, [
      { part: ownedPiece(root.id, "caption"), lines: box.lines },
      ...(box.body ? [{ part: ownedPiece(root.id, "body"), lines: box.body }] : []),
    ]),
    ...below(root).flatMap(n =>
      brokenWordsOf(n.id, [{ part: ownedPiece(n.id, "caption"), lines: nodeSize(n.caption, n.size ?? size).lines }]),
    ),
  ]
}

// 節の役ごとの描く色（TreeView.module.css と同じ。下線の形の節は塗らず、文字はテーマの文字の色、下線は節の色か枠線の色）
const BOX_ROLES = { fill: "var(--tree-node-fill)", text: "var(--tree-node-text)", line: "var(--tree-node-line)" }
const UNDERLINE_ROLES = { text: "var(--theme-text)", line: "var(--underline-color, var(--tree-node-line))" }

// 節（根は箱、ほかは節の形で）と、親から子への線の描いた色
export function treeAiColors(catalog: CoreCatalog, page: ItemPage, setting: (id: string) => unknown): AiColors {
  const root = treeRootOf(page)
  const nodes = root ? below(root) : []
  const shape = pageContext(catalog, page).setting(NODE_SHAPE) as NodeShape
  const kind = shape === "box" ? "node" : "node-underline"
  const kinds = {
    ...(root ? { node: BOX_ROLES } : {}),
    ...(nodes.length > 0
      ? { [kind]: kind === "node" ? BOX_ROLES : UNDERLINE_ROLES, line: { line: "var(--tree-line)" } }
      : {}),
  }
  const painted = [
    ...(root ? [{ id: root.id, kind: "node", own: nodePaint(root.color) ?? {} }] : []),
    ...nodes.map(n => ({ id: n.id, kind, own: nodePaint(n.color) ?? {} })),
  ]
  return presentationAiColors(catalog, page, setting, kit.id, kinds, painted)
}
