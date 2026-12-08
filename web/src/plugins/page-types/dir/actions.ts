// ディレクトリ構成図のアクション: 中身を足す（id の無い入れ子で受け、全部に id を振って返す）・パスの並びから組み立てる・名前と説明と色を替える（根も）・
// 中身ごと消す（根は消せない）・中身ごとほかのフォルダへ移す（付け替えと並びの入れ替え）・フォルダを開け閉めする・フォルダの直下を名前で並べる。
// ページのフィールド root を書き換える。書き換えた行が紙に入らなければ断る。ディレクトリ構成図のプレゼンテーションについて来る
import { z } from "zod"
import type { CoreCatalog, Declined, ItemPage } from "../../../plugin-api"
import { contentIdMaker, declined, growOf, richText } from "../../base"
import { addNodes, buildPaths, changeNode, moveNode, nodeOf, pathTo, removeNode, setClosed, sortFolder } from "./edit"
import { dirFits } from "./fit"
import { kit } from "./kit"
import {
  type DirFolder,
  descriptionText,
  dirRootOf,
  giveIds,
  NewNodeSchema,
  nameText,
  newNodeOf,
  newNodesProblem,
} from "./node"
import { iconProblem, iconsDescription } from "./node-icon-enum"

const ON_DIRS = { presentations: [kit.name("dir")] }

// ページ page の根と、根を替えたページを作る関数（ディレクトリ構成図のページでなければ断る。替えた行が紙に入らなければ断る）
function dirOf(page: ItemPage, catalog: CoreCatalog) {
  const root = dirRootOf(page)
  if (!root) return declined("the page is not a directory page")
  return {
    root,
    put: (next: DirFolder): ItemPage | Declined => {
      const written = { ...page, root: next }
      return dirFits(catalog, written, growOf(catalog, written), next)
        ? written
        : { declined: "the rows would not fit on the paper" }
    },
  }
}

// 中身 id がフォルダでないわけ（フォルダなら undefined）
function notFolder(root: DirFolder, id: string): string | undefined {
  const node = nodeOf(root, id)
  if (!node) return `there is no folder or file ${id} on the page`
  return node.kind === "folder" ? undefined : `${id} is a file, not a folder`
}

// 中身 id をフォルダ parent の index の所へ移せないわけ（moveNode が断る場合）
function moveProblem(root: DirFolder, id: string, parent: string, index: number | undefined): string {
  if (root.id === id) return "the root cannot be moved"
  if (!nodeOf(root, id)) return `there is no folder or file ${id} on the page`
  if (id === parent || pathTo(root, parent)?.some(f => f.id === id)) return `${parent} is ${id} itself or inside it`
  return notFolder(root, parent) ?? `index ${index} is past the end of ${parent} (counted without ${id})`
}

export const NODE_ADD = kit.defineAction({
  id: "node-add",
  attach: ON_DIRS,
  aiDescription:
    "Add folders and files to a directory page, in the folder parent (the root's id for its top level), at index among its contents (the end without it). nodes are nested (write no ids; only folders have children and closed); every node gets an id, returned in nodes in the same nesting. Refused if the page is not a directory page, parent is not a folder in it, index is past the end, or the rows would not fit on the paper.",
  title: "Add nodes",
  target: "page",
  args: z.strictObject({
    parent: z.string().min(1),
    index: z.number().int().min(0).optional(),
    nodes: z.array(NewNodeSchema).min(1),
  }),
  describeArgs: catalog =>
    z.strictObject({
      parent: z.string().min(1),
      index: z.number().int().min(0).optional(),
      nodes: z.array(newNodeOf(iconsDescription(catalog))).min(1),
    }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const dir = dirOf(page, ctx.catalog)
    if ("declined" in dir) return dir
    const problem = newNodesProblem(args.nodes, (kind, icon) => iconProblem(ctx.catalog, kind, icon))
    if (problem) return { declined: problem }
    const given = giveIds(args.nodes, contentIdMaker(page, ctx.newId))
    const next = addNodes(dir.root, args.parent, given.nodes, args.index)
    if (!next)
      return { declined: notFolder(dir.root, args.parent) ?? `index ${args.index} is past the end of ${args.parent}` }
    const written = dir.put(next)
    return "declined" in written ? written : { next: written, result: { nodes: given.ids } }
  },
})

export const PATHS_ADD = kit.defineAction({
  id: "paths-add",
  attach: ON_DIRS,
  aiDescription:
    "Build folders and files on a directory page from paths, such as a listing of a real folder. Each path is relative to the folder parent (the root's id for its top level) and split by /; a path ending in / is a folder, any other is a file, and the parts before the last are folders. A folder or file already there with the same name (marks removed) and kind is used instead of adding another, so the same paths twice add nothing; new ones go at the end of their folder. Returns ids: the id each path points at, in the order of paths. Refused if parent is not a folder in the page, a path is empty, or the rows would not fit on the paper.",
  title: "Add paths",
  target: "page",
  args: z.strictObject({
    parent: z.string().min(1),
    paths: z.array(richText("A path; each part is a name.", "rich").min(1)).min(1),
  }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const dir = dirOf(page, ctx.catalog)
    if ("declined" in dir) return dir
    const built = buildPaths(dir.root, args.parent, args.paths, contentIdMaker(page, ctx.newId))
    if (!built) return { declined: notFolder(dir.root, args.parent) ?? "a path has nothing but /" }
    const written = dir.put(built.root)
    return "declined" in written ? written : { next: written, result: { ids: built.ids } }
  },
})

export const NODE_UPDATE = kit.defineAction({
  id: "node-update",
  attach: ON_DIRS,
  aiDescription:
    "Change a folder or file of a directory page (the root too): its name, its description (null or empty removes it) and its icon (the id of a value of the enum node-icon that fits its kind, listed in the arguments; null for the kind's default). Only what is given changes. Returns nothing. Refused for a node not in the page or when the rows would not fit on the paper.",
  title: "Update node",
  target: "page",
  args: z.strictObject({
    node: z.string().min(1),
    name: nameText().optional(),
    description: descriptionText().nullable().optional(),
    icon: z.string().min(1).nullable().optional(),
  }),
  describeArgs: catalog =>
    z.strictObject({
      node: z.string().min(1),
      name: nameText().optional(),
      description: descriptionText().nullable().optional(),
      icon: z.string().min(1).nullable().optional().describe(iconsDescription(catalog)),
    }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const dir = dirOf(page, ctx.catalog)
    if ("declined" in dir) return dir
    const target = nodeOf(dir.root, args.node)
    if (target && typeof args.icon === "string") {
      const problem = iconProblem(ctx.catalog, target.kind, args.icon)
      if (problem) return { declined: problem }
    }
    const next = changeNode(dir.root, args.node, { name: args.name, description: args.description, icon: args.icon })
    if (!next) return { declined: `there is no folder or file ${args.node} on the page` }
    const written = dir.put(next)
    return "declined" in written ? written : { next: written, result: {} }
  },
})

export const NODE_REMOVE = kit.defineAction({
  id: "node-remove",
  attach: ON_DIRS,
  aiDescription:
    "Remove a folder or file of a directory page, with everything in it. Returns nothing. Refused for the root or a node not in the page.",
  title: "Remove node",
  target: "page",
  args: z.strictObject({ node: z.string().min(1) }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const dir = dirOf(page, ctx.catalog)
    if ("declined" in dir) return dir
    const next = removeNode(dir.root, args.node)
    if (!next)
      return {
        declined:
          args.node === dir.root.id
            ? "the root cannot be removed"
            : `there is no folder or file ${args.node} on the page`,
      }
    const written = dir.put(next)
    return "declined" in written ? written : { next: written, result: {} }
  },
})

export const NODE_MOVE = kit.defineAction({
  id: "node-move",
  attach: ON_DIRS,
  aiDescription:
    "Move a folder or file of a directory page, with everything in it, into the folder parent (the root's id for its top level) at index among its contents counted without the moved node (the end without it). Use it to move a node to another folder or reorder a folder's contents. Returns nothing. Refused for the root, a node or parent not in the page, a parent that is a file or inside the moved node, index past the end, or when the rows would not fit on the paper.",
  title: "Move node",
  target: "page",
  args: z.strictObject({
    node: z.string().min(1),
    parent: z.string().min(1),
    index: z.number().int().min(0).optional(),
  }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const dir = dirOf(page, ctx.catalog)
    if ("declined" in dir) return dir
    const next = moveNode(dir.root, args.node, args.parent, args.index)
    if (!next) return { declined: moveProblem(dir.root, args.node, args.parent, args.index) }
    const written = dir.put(next)
    return "declined" in written ? written : { next: written, result: {} }
  },
})

export const FOLDER_CLOSE = kit.defineAction({
  id: "folder-close",
  attach: ON_DIRS,
  visitorLocal: true,
  aiDescription:
    "Close a folder of a directory page (the root too), hiding its contents, or open it with closed false. Everyone sees it the same way. Returns nothing. Refused for a file, a node not in the page, or when opening it would not fit on the paper.",
  title: "Open or close folder",
  target: "page",
  args: z.strictObject({ folder: z.string().min(1), closed: z.boolean() }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const dir = dirOf(page, ctx.catalog)
    if ("declined" in dir) return dir
    const next = setClosed(dir.root, args.folder, args.closed)
    if (!next) return { declined: notFolder(dir.root, args.folder) ?? `${args.folder} cannot be opened or closed` }
    const written = dir.put(next)
    return "declined" in written ? written : { next: written, result: {} }
  },
})

export const FOLDER_SORT = kit.defineAction({
  id: "folder-sort",
  attach: ON_DIRS,
  aiDescription:
    "Sort the direct contents of a folder of a directory page (the root too) by name once: folders first, then files, each ascending (asc) or descending (desc). Names compare without marks and case, numbers by value. Folders inside keep their own order. Returns nothing. Refused for a file or a node not in the page.",
  title: "Sort folder",
  target: "page",
  args: z.strictObject({ folder: z.string().min(1), order: z.enum(["asc", "desc"]) }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const dir = dirOf(page, ctx.catalog)
    if ("declined" in dir) return dir
    const next = sortFolder(dir.root, args.folder, args.order)
    if (!next) return { declined: notFolder(dir.root, args.folder) ?? `${args.folder} cannot be sorted` }
    const written = dir.put(next)
    return "declined" in written ? written : { next: written, result: {} }
  },
})
