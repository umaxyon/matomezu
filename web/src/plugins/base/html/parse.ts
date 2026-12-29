// HTML の原文を読む（ブラウザと同じ決まりで木にする）。外のライブラリ parse5 を読むのはこのファイルだけで、読んだ木は外に出さず、
// 原文の位置付きの木（HtmlDocument）に移して返す。字の所（鳥で選んだ字・検索の当たり）を原文の位置に引くため、字のノードは字ごとの原文の位置を持つ。
// 描かない物（スクリプト・ほかの文書や外の物を読み込む要素・属性）は、ここで落とす（描く窓の CSP と sandbox に加えた、もう一重の守り）
import { type DefaultTreeAdapterTypes as P, parse, parseFragment } from "parse5"

// 原文の中の位置（文字列の添え字。end は含まない）
interface HtmlRange {
  start: number
  end: number
}

type HtmlNamespace = "html" | "svg" | "math"

interface HtmlAttribute {
  name: string
  value: string
  namespace?: string // xlink:href などの名前空間（無ければ無い）
}

// 字のノード: value の字ごとの原文の位置 at（value と同じ長さ。実体参照 &amp; などから来た字は、その参照の頭の位置）と、ノード全体の原文の範囲
export interface HtmlText {
  kind: "text"
  value: string
  at: readonly number[]
  range: HtmlRange
}

export interface HtmlElement {
  kind: "element"
  name: string
  namespace: HtmlNamespace
  attributes: readonly HtmlAttribute[]
  children: readonly HtmlNode[]
}

export type HtmlNode = HtmlElement | HtmlText

// 文書: html・head・body の要素の属性（lang・class・style など）と、head と body の中身
export interface HtmlDocument {
  htmlAttributes: readonly HtmlAttribute[]
  head: readonly HtmlNode[]
  bodyAttributes: readonly HtmlAttribute[]
  body: readonly HtmlNode[]
}

const NAMESPACES: Readonly<Record<string, HtmlNamespace>> = {
  "http://www.w3.org/1999/xhtml": "html",
  "http://www.w3.org/2000/svg": "svg",
  "http://www.w3.org/1998/Math/MathML": "math",
}

// 描かない要素（中身ごと）: スクリプト、ほかの文書・外の物を読み込む・埋め込む物、文書の決まりを変える物（base・meta）、フォーム
const DROPPED = new Set([
  "script",
  "noscript",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "portal",
  "link",
  "meta",
  "base",
  "form",
  "template",
])

// 描かない属性: イベント（on…）と、外の物を読む・ほかへ移る属性（画像の src と、リンクの href は残す。CSP と、押したのを受ける画面が扱う）
const DROPPED_ATTRIBUTES = new Set([
  "srcset",
  "poster",
  "action",
  "formaction",
  "ping",
  "background",
  "lowsrc",
  "dynsrc",
  "longdesc",
  "manifest",
  "data",
  "codebase",
])

const URL_BREAKS = /[\t\n\r]/g // ブラウザは URL のどこにあっても読み飛ばす
// biome-ignore lint/suspicious/noControlCharactersInRegex: ブラウザは URL の頭の制御文字を読み飛ばすので、それも見る
const SCRIPT_URL_HEAD = /^[\s\u0000-\u001f]*(?:javascript|vbscript|data:text\/html)/i

// 行き先に書くとスクリプトになる URL（javascript: など。先頭の空白と制御文字と、途中のタブと改行は無視して見る）
const isScriptUrl = (url: string): boolean => SCRIPT_URL_HEAD.test(url.replace(URL_BREAKS, ""))

function attributesOf(attrs: readonly P.Element["attrs"][number][]): HtmlAttribute[] {
  return attrs.flatMap(a => {
    const name = a.name.toLowerCase()
    if (name.startsWith("on") || DROPPED_ATTRIBUTES.has(name)) return []
    if ((name === "href" || name === "src" || name === "xlink:href") && isScriptUrl(a.value)) return []
    return [
      {
        name: a.prefix ? `${a.prefix}:${a.name}` : a.name,
        value: a.value,
        ...(a.namespace ? { namespace: a.namespace } : {}),
      },
    ]
  })
}

// 原文 source の範囲 [start, end) が、字 value になるときの、字ごとの原文の位置。
// 実体参照は、& から読んで字が替わり、次の 1 字を足しても後ろにその字が付くだけになる、一番短い所までを 1 つの参照とみなす（parse5 に読ませて確かめる）。
// 合わなければ（ほかの所の字と 1 つのノードにまとまったなど）、どの字もノードの頭の位置にする
function positionsOf(source: string, start: number, end: number, value: string): number[] {
  const whole = () => value.split("").map(() => start)
  const at: number[] = []
  let i = start
  let j = 0
  while (j < value.length) {
    if (i >= end) return whole()
    const ref = source[i] === "&" ? referenceAt(source, i, end) : undefined
    if (ref && value.startsWith(ref.read, j)) {
      for (let k = 0; k < ref.read.length; k++) at.push(i)
      i = ref.end
      j += ref.read.length
      continue
    }
    if (source[i] !== value[j]) return whole()
    at.push(i)
    i += 1
    j += 1
  }
  return at
}

// 原文 source の i から始まる実体参照の終わりと、読んだ字（参照でなければ undefined）。参照は長くても 40 字まで見る
function referenceAt(source: string, i: number, end: number): { end: number; read: string } | undefined {
  for (let e = i + 2; e <= Math.min(end, i + 40); e++) {
    const piece = source.slice(i, e)
    const read = textOfFragment(piece)
    if (read === piece) continue
    if (e === end || textOfFragment(source.slice(i, e + 1)) === read + source[e]) return { end: e, read }
  }
  return undefined
}

// 原文の切れ端 piece を、文の中の字として読んだ字
function textOfFragment(piece: string): string {
  const read = parseFragment(piece).childNodes
  return read.length === 1 && read[0]?.nodeName === "#text" ? (read[0] as P.TextNode).value : ""
}

function nodesOf(source: string, nodes: readonly P.ChildNode[]): HtmlNode[] {
  return nodes.flatMap((n): HtmlNode[] => {
    if (n.nodeName === "#text") {
      const text = n as P.TextNode
      const loc = text.sourceCodeLocation
      const range = loc ? { start: loc.startOffset, end: loc.endOffset } : { start: 0, end: 0 }
      const at = loc ? positionsOf(source, range.start, range.end, text.value) : text.value.split("").map(() => 0)
      return [{ kind: "text", value: text.value, at, range }]
    }
    if (n.nodeName === "#comment" || n.nodeName === "#documentType") return []
    const el = n as P.Element
    const namespace = NAMESPACES[el.namespaceURI]
    if (!namespace || (namespace === "html" && DROPPED.has(el.tagName))) return []
    if (namespace !== "html" && (el.tagName === "script" || el.tagName === "foreignObject")) return []
    return [
      {
        kind: "element",
        name: el.tagName,
        namespace,
        attributes: attributesOf(el.attrs),
        children: nodesOf(source, el.childNodes),
      },
    ]
  })
}

// 原文 source を読む（改行は \n にそろえてある物を渡す。位置は渡した字の添え字）
export function parseHtml(source: string): HtmlDocument {
  const doc = parse(source, { sourceCodeLocationInfo: true })
  const html = doc.childNodes.find((n): n is P.Element => n.nodeName === "html")
  const part = (name: "head" | "body") => html?.childNodes.find((n): n is P.Element => n.nodeName === name)
  const head = part("head")
  const body = part("body")
  return {
    htmlAttributes: html ? attributesOf(html.attrs) : [],
    head: head ? nodesOf(source, head.childNodes) : [],
    bodyAttributes: body ? attributesOf(body.attrs) : [],
    body: body ? nodesOf(source, body.childNodes) : [],
  }
}

// 文書の見える字（head の中と style の中は除く。検索が探す字）と、その字ごとの原文の位置
export function visibleTextOf(doc: HtmlDocument): { text: string; at: number[] } {
  let text = ""
  const at: number[] = []
  const walk = (nodes: readonly HtmlNode[]) => {
    for (const n of nodes) {
      if (n.kind === "text") {
        text += n.value
        at.push(...n.at)
      } else if (n.name !== "style" && n.name !== "title") walk(n.children)
    }
  }
  walk(doc.body)
  return { text, at }
}
