// HTML の書き出しで、刷る物（PrintOutput）の紙を写す: 紙の要素を写し、中の画像（img・SVG の image・style の url()）を data: に替え、
// 同じ所の枠（iframe。HTML のページなど）は中の文書を同じように写して srcdoc に入れる（枠の中の CSP は外す。書き出した文書の CSP が効く）。
// 見た目は文書のスタイルシートを全部写す（url() は data: に）。明暗・動きを減らすなどの利用者の環境の @media は、今当たる物だけ中身を残し、当たらない物は入れない
// （開いた窓の環境で見た目を変えない）。字（@font-face）は、写した物の字が unicode-range に当たる物だけを、ファイルを data: にして入れる

import { attributesText, styleText } from "./export-html"
import { codePointsOf, type FaceCandidate, facesToCopy, familyOrder, parseUnicodeRange } from "./export-html-fonts"
import type { ExportSheet } from "./export-tabs"
import { PRINT_ONLY_ATTR } from "./print-pages"

// ファイルを読む口（画面の文書と同じ所の url の中身。インスタンスの readFile）
export type ReadFile = (url: string) => Promise<Blob>

// 写した紙: 紙の要素の HTML と、その紙のページの id

export interface Captured {
  sheets: readonly ExportSheet[] // 刷る順
  css: string
  fonts: string
  worldStyle: string
  htmlAttributes: readonly (readonly [string, string])[]
}

// 刷る物 output（data-print-output の要素）の紙を写す。fontsCss は字の @font-face のファイルの URL（無ければ空）、extraText は、写した物のほかに書き出す文書に出す字（タブの名前など）
export async function captureOutput(
  output: HTMLElement,
  read: ReadFile,
  fontsCss: string,
  extraText: string,
): Promise<Captured> {
  const doc = output.ownerDocument
  const files = { read: fileReader(read), fonts: fontsCss && new URL(".", fontsCss).href }
  const elements = Array.from(output.querySelectorAll<HTMLElement>(":scope > [data-print-sheet]"))
  const sheets: ExportSheet[] = []
  let texts = extraText
  for (const el of elements) {
    const copy = await copyTree(el, files)
    texts += copy.text
    sheets.push({ page: el.dataset.sheetPage ?? "", html: copy.element.outerHTML })
  }
  const order = familyOrder(getComputedStyle(output).getPropertyValue("--page-font"))
  const style = await stylesOf(doc, files, codePointsOf(texts), order)
  return {
    sheets,
    css: style.css,
    fonts: style.fonts,
    worldStyle: output.getAttribute("style") ?? "",
    htmlAttributes: Array.from(doc.documentElement.attributes).map(a => [a.name, a.value] as const),
  }
}

// 読んだファイルを data: にする（同じ url は 1 度だけ読む）。読めない物は空（描かない）
interface Files {
  read: (url: string) => Promise<string>
  fonts: string // 字のファイルの置き場の URL（/ で終わる。無ければ空）
}

// 枠の文書 doc の中で読む物: CSP の meta を持つ枠は、画面で外の物を出さないので、字のファイルだけを読む（中の枠にも引き継ぐ）。
// CSP の中身は見ないので、もっと緩い CSP の枠でも字のほかは空になる
function filesIn(doc: Document, files: Files): Files {
  const metas = Array.from(doc.querySelectorAll("meta[http-equiv]"))
  if (!metas.some(isCsp)) return files
  const { read, fonts } = files
  const shown = (url: string) => url.startsWith("data:") || (fonts !== "" && url.startsWith(fonts))
  return { read: async url => (shown(url) ? await read(url) : ""), fonts }
}

const isCsp = (e: Element): boolean =>
  e.tagName === "META" && e.getAttribute("http-equiv")?.toLowerCase() === "content-security-policy"

function fileReader(read: ReadFile): Files["read"] {
  const cache = new Map<string, Promise<string>>()
  return url => {
    if (url === "" || url.startsWith("data:")) return Promise.resolve(url)
    let found = cache.get(url)
    if (!found) {
      found = read(url).then(dataUrlOf, () => "")
      cache.set(url, found)
    }
    return found
  }
}

async function dataUrlOf(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${blob.type || "application/octet-stream"};base64,${btoa(binary)}`
}

// 要素 el を写す（画像を data: に、枠を srcdoc に）。写した要素と、中の字（枠の中の字は枠の文書が持つので数えない）
async function copyTree(el: HTMLElement, files: Files): Promise<{ element: HTMLElement; text: string }> {
  const copy = el.cloneNode(true) as HTMLElement
  for (const s of Array.from(copy.querySelectorAll("script"))) s.remove()
  const frames = Array.from(el.querySelectorAll("iframe"))
  const copied = Array.from(copy.querySelectorAll("iframe"))
  for (const [i, frame] of frames.entries()) {
    const to = copied[i]
    if (!to) continue
    const inner = frame.contentDocument
    to.removeAttribute("src")
    to.setAttribute("srcdoc", inner?.documentElement ? await copyDocument(inner, filesIn(inner, files)) : "")
  }
  await inlineImages(copy, el.ownerDocument.baseURI, files)
  const text = textOf(copy)
  return { element: copy, text }
}

// 枠の中の文書 doc を、外を読まない文書 1 つにする（中の CSP の meta とスクリプトは外す）
async function copyDocument(doc: Document, files: Files): Promise<string> {
  const body = doc.body ? await copyTree(doc.body, files) : null
  const root = doc.documentElement
  const order = familyOrder(root ? (doc.defaultView?.getComputedStyle(root).fontFamily ?? "") : "")
  const style = await stylesOf(doc, files, codePointsOf(body?.text ?? ""), order)
  const head = Array.from(doc.head?.children ?? [])
    .filter(e => e.tagName === "META" && !isCsp(e))
    .map(e => e.outerHTML)
    .join("")
  const attrs = attributesText(Array.from(doc.documentElement.attributes).map(a => [a.name, a.value] as const))
  return `<!doctype html><html${attrs}><head>${head}<style>${styleText(style.fonts)}</style><style>${styleText(style.css)}</style></head>${body?.element.outerHTML ?? "<body></body>"}</html>`
}

// 写した要素の字（style・script の中は数えない）
function textOf(el: HTMLElement): string {
  let out = ""
  const walk = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const parent = n.parentElement?.tagName
    if (parent !== "STYLE" && parent !== "SCRIPT") out += n.nodeValue ?? ""
  }
  return out
}

const XLINK = "http://www.w3.org/1999/xlink"

// 写した要素の中の画像を data: に替える（img の src。srcset は外す。SVG の image の href。style の url()）
async function inlineImages(root: HTMLElement, base: string, files: Files): Promise<void> {
  for (const img of Array.from(root.querySelectorAll("img"))) {
    img.removeAttribute("srcset")
    img.removeAttribute("loading")
    const src = img.getAttribute("src")
    if (src !== null) img.setAttribute("src", await files.read(absolute(src, base)))
  }
  for (const image of Array.from(root.querySelectorAll("image"))) {
    const href = image.getAttribute("href")
    if (href !== null) image.setAttribute("href", await files.read(absolute(href, base)))
    const old = image.getAttributeNS(XLINK, "href")
    if (old !== null) image.setAttributeNS(XLINK, "xlink:href", await files.read(absolute(old, base)))
  }
  const styled = [root, ...Array.from(root.querySelectorAll<HTMLElement>("[style]"))]
  for (const el of styled) {
    const style = el.getAttribute("style")
    if (style?.includes("url(")) el.setAttribute("style", await inlineUrls(style, base, files))
  }
}

// url() の中を、base から引いた所の中身の data: に替える
async function inlineUrls(css: string, base: string, files: Files): Promise<string> {
  const found = Array.from(css.matchAll(URL_PATTERN))
  let out = css
  for (const m of found) {
    const raw = m[2] ?? m[3] ?? ""
    if (raw.startsWith("data:") || raw.startsWith("#")) continue
    out = out.replace(m[0], `url("${await files.read(absolute(raw, base))}")`)
  }
  return out
}

const URL_PATTERN = /url\(\s*(["']?)((?:(?!\1\s*\)).)*)\1\s*\)|url\(\s*([^)"'\s]+)\s*\)/g

// 文書と同じ所でない url は読まない（空にする）
function absolute(url: string, base: string): string {
  if (url.startsWith("data:")) return url
  try {
    const at = new URL(url, base)
    return at.protocol === "http:" || at.protocol === "https:" || at.protocol === "blob:" ? at.href : ""
  } catch {
    return ""
  }
}

// 文書 doc のスタイルシートを全部写す（字は、used の字を描く物だけ。字体の並び order に入る字体は、字ごとに並びの前の字体の物だけ: facesToCopy）
async function stylesOf(
  doc: Document,
  files: Files,
  used: ReadonlySet<number>,
  order: readonly string[],
): Promise<{ css: string; fonts: string }> {
  const css: string[] = []
  const faces: FoundFace[] = []
  const view = doc.defaultView
  // 刷る物のほかを隠す規則（PRINT_ONLY_ATTR）は写さない（書き出した文書には刷る物の入れ物が無く、刷ると中身まで消える）
  const sheets = [...Array.from(doc.styleSheets), ...(doc.adoptedStyleSheets ?? [])].filter(
    s => !(s.ownerNode as Element | null)?.hasAttribute?.(PRINT_ONLY_ATTR),
  )
  for (const sheet of sheets) {
    const base = sheet.href ?? doc.baseURI
    const rules = rulesOf(sheet)
    for (const rule of rules) await copyRule(rule, base, files, view, css, faces)
  }
  const keep = facesToCopy(faces, used, order)
  const fonts: string[] = []
  for (const [i, f] of faces.entries()) if (keep[i]) fonts.push(await inlineUrls(f.rule.cssText, f.base, files))
  return { css: css.join("\n"), fonts: fonts.join("\n") }
}

// 写す候補の @font-face（規則と、その url を読む所）
interface FoundFace extends FaceCandidate {
  rule: CSSFontFaceRule
  base: string
}

function rulesOf(sheet: CSSStyleSheet): readonly CSSRule[] {
  try {
    return Array.from(sheet.cssRules)
  } catch {
    return [] // 別の所のスタイルシートは読めない
  }
}

async function copyRule(
  rule: CSSRule,
  base: string,
  files: Files,
  view: Window | null,
  css: string[],
  faces: FoundFace[],
): Promise<void> {
  if (isRule(rule, "CSSFontFaceRule", view)) {
    const style = rule.style
    faces.push({
      rule,
      base,
      family: style
        .getPropertyValue("font-family")
        .trim()
        .replace(/^["']|["']$/g, ""),
      weight: style.getPropertyValue("font-weight").trim() || "400",
      style: style.getPropertyValue("font-style").trim() || "normal",
      ranges: parseUnicodeRange(style.getPropertyValue("unicode-range")),
    })
    return
  }
  if (isRule(rule, "CSSImportRule", view)) {
    const inner = rule.styleSheet
    if (inner) for (const r of rulesOf(inner)) await copyRule(r, inner.href ?? base, files, view, css, faces)
    return
  }
  if (isRule(rule, "CSSMediaRule", view) && USER_MEDIA.test(rule.media.mediaText)) {
    if (!view?.matchMedia(rule.media.mediaText).matches) return
    for (const r of Array.from(rule.cssRules)) await copyRule(r, base, files, view, css, faces)
    return
  }
  const text = rule.cssText
  css.push(text.includes("url(") ? await inlineUrls(text, base, files) : text)
}

// 規則の種類か（枠の中の文書の規則は、枠の窓 view の種類で見る。その種類を持たない窓では、どれでもない）
interface RuleKinds {
  CSSFontFaceRule: CSSFontFaceRule
  CSSImportRule: CSSImportRule
  CSSMediaRule: CSSMediaRule
}
function isRule<K extends keyof RuleKinds>(rule: CSSRule, kind: K, view: Window | null): rule is RuleKinds[K] {
  const kinds = (view ?? globalThis) as unknown as Partial<Record<K, new () => RuleKinds[K]>>
  const ctor = kinds[kind]
  return ctor !== undefined && rule instanceof ctor
}

// 利用者の環境で当たりが変わる @media（明暗・動きを減らす・色の濃さなど）。今の窓で当たるかで残すか落とすかを決めるので、
// 幅などの条件を同じ @media に混ぜると、書き出した窓の幅でなく今の窓の幅で決まる（画面の CSS は混ぜない）
const USER_MEDIA = /prefers-|forced-colors|inverted-colors/
