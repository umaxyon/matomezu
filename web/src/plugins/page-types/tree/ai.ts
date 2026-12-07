// AI に見せる、木の描いた結果（read_page に添える。base の aiTruncated と aiColors）: 文字が全部は出ない節と、節と線の描いた色。
// 節の大きさは選び方（size.ts）で決まり、形の大きさのように変えられないので、要る大きさは添えない（最大で固定の節は、選び方を変えれば出る）
import type { CoreCatalog, ItemPage } from "../../../plugin-api"
import {
  type AiColors,
  type AiTruncated,
  type DrawnPaint,
  drawnAiColors,
  pageContext,
  type UserSetting,
} from "../../base"
import { kit } from "./kit"
import { captionClipped } from "./layout"
import { type TreeNode, treeRootOf } from "./node"
import { nodePaint } from "./paint"
import { NODE_SHAPE, type NodeShape } from "./shape"
import { NODE_SIZE, type NodeSize } from "./size"

// 根の下の節の並び（深さ優先で、根に近い順）
const below = (node: { children?: TreeNode[] }): TreeNode[] => (node.children ?? []).flatMap(c => [c, ...below(c)])

// キャプションが … で切れた節（根は、ページの選び方で測る）
export function treeAiTruncated(catalog: CoreCatalog, page: ItemPage): AiTruncated[] {
  const root = treeRootOf(page)
  if (!root) return []
  const size = pageContext(catalog, page).setting(NODE_SIZE) as NodeSize
  const clipped = [
    ...(captionClipped(root.caption, size) ? [root.id] : []),
    ...below(root).flatMap(n => (captionClipped(n.caption, n.size ?? size) ? [n.id] : [])),
  ]
  return clipped.map(id => ({ id, parts: ["caption"] }))
}

// 節の役ごとの描く色（TreeView.module.css と同じ。下線の形の節は塗らず、文字はテーマの文字の色、下線は節の色か枠線の色）
const BOX_ROLES = { fill: "var(--tree-node-fill)", text: "var(--tree-node-text)", line: "var(--tree-node-line)" }
const UNDERLINE_ROLES = { text: "var(--theme-text)", line: "var(--underline-color, var(--tree-node-line))" }

// 節（根は箱、ほかは節の形で）と、親から子への線の描いた色
export function treeAiColors(catalog: CoreCatalog, page: ItemPage, setting: UserSetting): AiColors {
  const root = treeRootOf(page)
  const shape = pageContext(catalog, page).setting(NODE_SHAPE) as NodeShape
  const node = (n: { id: string; color?: string }, as: NodeShape): DrawnPaint => ({
    id: n.id,
    kind: as === "box" ? "node" : "node-underline",
    roles: as === "box" ? BOX_ROLES : UNDERLINE_ROLES,
    own: nodePaint(n.color),
  })
  const drawn: DrawnPaint[] = root
    ? [
        node(root, "box"),
        ...below(root).map(n => node(n, shape)),
        ...(below(root).length > 0 ? [{ id: "line", kind: "line", roles: { line: "var(--tree-line)" } }] : []),
      ]
    : []
  return drawnAiColors(catalog, page, setting, kit.id, drawn)
}
