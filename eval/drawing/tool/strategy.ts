// 描き方の指針を比べる道具の、差し込み（ストラテジ）の形と、差し込む所（ポイント）の表。
// ストラテジは、回す 1 回（セル）を受けて、どのポイントに何の文を差し込むかを返す。モデル・プログラム・お題・モードで選び分けてよい。
// ポイントを足すときは POINTS に 1 つ足す（参加の文・matomezu run のラッパーなど）

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

// お題: 頼む文と、描いた図が満たすべき物（答えのキー）
export interface Subject {
  id: string
  set: "tune" | "check" // tune は指針を直すのに使う。check は確かめるだけに使い、これに合わせて直さない
  title: string
  request: string
  // 合うページのタイプ（書けば、道具はページを用意せず、AI がページを足す所から任せる。選んだタイプがこの中にあるかを数える）。
  // item を添えた物は、そのタイプのページにその種類の物が置かれていて合う（データセットはデータセットのフォルダにしか置けないので、数は図面のデータの図形で見せる）
  types?: (string | { type: string; item: string })[]
  keys: {
    words: string[] // 図のどこかに出るべき言葉
    lines: [string, string][] // この言葉を持つ形から、この言葉を持つ形への線
    nest: [string, string][] // この言葉を持つ形が、この言葉を持つ形の中にある
  }
}

// 回す 1 回
export interface Cell {
  program: string // AI のプログラム（programs.ts の PROGRAMS の名前）
  model: string
  effort?: string
  mode: string // 状況やモードの名前（plan が決める。ストラテジが選び分けに使う）
  subject: Subject
  strategy: string
  repeat: number
}

// 差し込む所: page-type-guide は actions のページのタイプの全文（drawingGuide）、page-type-index は actions の目次のそのタイプ（drawingGuide）、
// prompt-before / prompt-after は AI に渡す頼みの文の前と後
// それぞれ、製品から AI に届けられる所（product）か、比べるときだけの所（eval: 利用者の頼みの文の前後は製品が差し込めない。効き目の上限を測る物）か
export const POINTS = {
  "page-type-guide": "product",
  "page-type-index": "product",
  "prompt-before": "eval",
  "prompt-after": "eval",
} as const
export type Point = keyof typeof POINTS

// 差し込みが製品から届く所だけか（勝ったストラテジを製品へそのまま移せるか）
export const productOnly = (injections: readonly Injection[]) => injections.every(i => POINTS[i.point] === "product")

export interface Injection {
  point: Point
  text: string
  ja?: string // text の日本語の版（比べる画面で見る人のため。AI には渡さない）
  pageType?: string // page-type-* のとき（無ければ図面）
}

export interface Strategy {
  id: string
  description: string // 日本語で、何を差し込むか
  inject(cell: Cell): Injection[]
}

export const DRAWING = "@matomezu/drawing:drawing"

// 指針の文（eval/drawing/guides/<name>.en.md）
export const guide = (root: string, name: string): string =>
  readFileSync(join(root, "guides", `${name}.en.md`), "utf8").trim()

// 指針の文の日本語の版（eval/drawing/guides/<name>.ja.md。無ければ undefined）
export const guideJa = (root: string, name: string): string | undefined => {
  const file = join(root, "guides", `${name}.ja.md`)
  return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined
}

// 差し込みを、試しの常駐の差し替えのファイル（dev_guides.go の形）と、頼みの文の前後に分ける
export function applyInjections(injections: readonly Injection[]): {
  guides: Record<string, { guide?: string; index?: string }>
  before: string
  after: string
} {
  const guides: Record<string, { guide?: string; index?: string }> = {}
  const before: string[] = []
  const after: string[] = []
  for (const inj of injections) {
    const type = inj.pageType ?? DRAWING
    switch (inj.point) {
      case "page-type-guide":
        guides[type] = { ...guides[type], guide: [guides[type]?.guide, inj.text].filter(Boolean).join("\n\n") }
        break
      case "page-type-index":
        guides[type] = { ...guides[type], index: [guides[type]?.index, inj.text].filter(Boolean).join(" ") }
        break
      case "prompt-before":
        before.push(inj.text)
        break
      case "prompt-after":
        after.push(inj.text)
        break
    }
  }
  return { guides, before: before.join("\n\n"), after: after.join("\n\n") }
}
