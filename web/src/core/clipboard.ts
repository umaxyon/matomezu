// OS のクリップボードの、matomezu の写し: コマンドの定義が clipboard（"copy" | "cut" | "paste"）を名乗ると、土台はそのコマンドを、
// キーを押した時ではなく、続いてブラウザが起こすクリップボードのイベント（copy・cut・paste）の中で行い、操作の clipboard でクリップボードを渡す。
// 写しは独自の形式 CLIP_FORMAT 1 つに、どの常駐の物か（host）・どのプラグインの何か（kind。書いたプラグインの id が頭に付く）・中身（data）を包んで書き、
// 写した物の文字を text/plain にも書く（メモ帳などに貼れるように。文字が空なら書かない）。
// 写しには、写した窓の機能台帳の定義の版（アイテム・ページのタイプの id → 版）も包む。
// 読むときは、ほかの常駐の物なら OTHER_HOST、両方の機能台帳に在る定義の版が違えば OTHER_VERSION、無いか形が違えば NO_CLIP_DATA、イベントの外なら NO_CLIP_EVENT。中身は古い版の窓や外のページからも来るので、読んだ側が形を確かめる。
// matomezu の写しでない文字（表計算からコピーした表など）は、text/plain をそのまま読む（readText）。
// 土台は、窓ごとに写し 1 つ（matomezuクリップ置き場。どのプラグインの何かと中身の組）も持つ: copy・cut を名乗るコマンドが書いた物と、コマンドが keep で置いた物。読み込み直すと消える。
// 右クリックのメニューからはブラウザが独自の形式を読ませないので、メニューの貼り付けは matomezuクリップ置き場の物を貼る（コマンドの文脈の windowClip で読む）

// 独自の形式（MIME の type）
export const CLIP_FORMAT = "application/x-matomezu"
// 写した物の文字の形式
export const TEXT_FORMAT = "text/plain"

// 読んだ物が無い（クリップボードのイベントの外・matomezu の写しでない・種類が違う・形が違う）
export const NO_CLIP_DATA: unique symbol = Symbol("no clip data")
// ほかの常駐の matomezu で写した物（画像などのページを指せないので、貼らない）
export const OTHER_HOST: unique symbol = Symbol("other host")
// 定義の版が今と違う窓で写した物（プラグインが上がった・戻った。データの形が違うかもしれないので、貼らない）
export const OTHER_VERSION: unique symbol = Symbol("other version")
// クリップボードのイベントの外で読んだ（イベントを起こさないキーに替えたときなど。 matomezuクリップ置き場を使う）
export const NO_CLIP_EVENT: unique symbol = Symbol("no clip event")

// コマンドが名乗る、クリップボードの使い方
export type ClipboardUse = "copy" | "cut" | "paste"

// コマンドの操作が渡す、クリップボード
export interface Clipboard {
  // 写しを書く: copy・cut を名乗るコマンドだけが、 matomezuクリップ置き場に置き（イベントの外でも）、copy・cut のイベントの中なら OS のクリップボードにも書く。kind は自分のプラグインの中の名前。
  // text は写した物の文字（装飾の無いただの文字）で、OS のクリップボードに書くときだけ text/plain として書く（空なら書かない。matomezuクリップ置き場には持たない）
  write(kind: string, data: unknown, text: string): void
  // 写しを読む（paste のイベントの中だけ）。中身か、NO_CLIP_DATA・OTHER_HOST・OTHER_VERSION（イベントの外なら NO_CLIP_EVENT）
  read(kind: string): unknown
  // 写した物の文字（text/plain）を読む（paste のイベントの中だけ。無ければ空。イベントの外なら NO_CLIP_EVENT）
  readText(): string | typeof NO_CLIP_EVENT
  // 読んで確かめた写しを、 matomezuクリップ置き場に置く（OS のクリップボードには書かない。clipboard を名乗るコマンドだけ）
  keep(kind: string, data: unknown): void
  // 貼ったファイル（paste のイベントの中だけ）を、コマンドを呼んだステージのビュー（ui の useFilePaste で受ける物）に渡す。ファイルか受ける物が無ければ false
  passFiles(): boolean
  // 確かめた写し data を、コマンドを呼んだステージのビュー（ui の useClipPaste で受ける物。ポインタの所に貼るなど）に渡す。受ける物が無ければ false
  passClip(data: unknown): boolean
}

// clipboard を名乗らないコマンドが受けるクリップボード（何も読み書きしない）
export const NO_CLIPBOARD: Clipboard = {
  write: () => {},
  read: () => NO_CLIP_EVENT,
  readText: () => NO_CLIP_EVENT,
  keep: () => {},
  passFiles: () => false,
  passClip: () => false,
}

// matomezuクリップ置き場: どのプラグインの何か（kind。書いたプラグインの id が頭に付く）と中身
export interface WindowClip {
  kind: string
  data: unknown
  defVersions: ClipVersions // 置いた時の定義の版
}

// 写した時の、機能台帳の定義の版（アイテム・ページのタイプの id → 版）
export type ClipVersions = Readonly<Record<string, number>>

// 写した時の版 copied と今の版 now で、両方に在る定義の版が違うか（片方にしか無い定義は比べない。写しの中身が読めるかは貼る側が確かめる）
const versionsDiffer = (copied: unknown, now: ClipVersions): boolean =>
  typeof copied === "object" &&
  copied !== null &&
  Object.entries(copied).some(([id, v]) => now[id] !== undefined && now[id] !== v)
// matomezuクリップ置き場に何も無い
export const NO_WINDOW_CLIP: unique symbol = Symbol("no window clip")

// クリップボードのイベントが運ぶ物（ブラウザの DataTransfer の、使う所だけ）
export interface ClipTransfer {
  getData(format: string): string
  setData(format: string, data: string): void
  readonly files: ArrayLike<File>
}

// イベントの外（OUTSIDE_EVENT）か、イベントの運ぶ物 transfer と常駐 host（窓の源）
export const OUTSIDE_EVENT: unique symbol = Symbol("outside event")
export type ClipEvent = typeof OUTSIDE_EVENT | { transfer: ClipTransfer; host: string }

// clipboard（use）を名乗るプラグイン owner のコマンドが受けるクリップボード。event はイベントの外か運ぶ物、
// toWindow は matomezuクリップ置き場に置く所、passFiles・passClip は呼んだステージのビューに渡す所
export function clipboardOn(
  event: ClipEvent,
  owner: string,
  use: ClipboardUse,
  give: {
    toWindow: (clip: WindowClip) => void
    defVersions: ClipVersions // 今の機能台帳の定義の版
    passFiles: (files: readonly File[]) => boolean
    passClip: (data: unknown) => boolean
  },
): Clipboard {
  const own = (kind: string) => `${owner}:${kind}`
  const files = event === OUTSIDE_EVENT ? [] : Array.from(event.transfer.files)
  return {
    write: (kind, data, text) => {
      if (use === "paste") return
      give.toWindow({ kind: own(kind), data, defVersions: give.defVersions })
      if (event === OUTSIDE_EVENT) return
      event.transfer.setData(
        CLIP_FORMAT,
        JSON.stringify({ host: event.host, kind: own(kind), data, defVersions: give.defVersions }),
      )
      if (text !== "") event.transfer.setData(TEXT_FORMAT, text)
    },
    read: kind => {
      if (event === OUTSIDE_EVENT) return NO_CLIP_EVENT
      const text = event.transfer.getData(CLIP_FORMAT)
      if (text === "") return NO_CLIP_DATA
      let wrapped: unknown
      try {
        wrapped = JSON.parse(text)
      } catch {
        return NO_CLIP_DATA
      }
      if (typeof wrapped !== "object" || wrapped === null || !("host" in wrapped) || !("kind" in wrapped))
        return NO_CLIP_DATA
      if (wrapped.kind !== own(kind)) return NO_CLIP_DATA
      if (wrapped.host !== event.host) return OTHER_HOST
      if ("defVersions" in wrapped && versionsDiffer(wrapped.defVersions, give.defVersions)) return OTHER_VERSION
      return "data" in wrapped ? wrapped.data : NO_CLIP_DATA
    },
    readText: () => (event === OUTSIDE_EVENT ? NO_CLIP_EVENT : event.transfer.getData(TEXT_FORMAT)),
    keep: (kind, data) => give.toWindow({ kind: own(kind), data, defVersions: give.defVersions }),
    passFiles: () => files.length > 0 && give.passFiles(files),
    passClip: data => give.passClip(data),
  }
}

// matomezuクリップ置き場 clip のうち、プラグイン owner の kind の物の中身（無ければ NO_CLIP_DATA。置いた時と今の版 now で定義の版が違えば OTHER_VERSION）
export const windowClipOf = (
  clip: WindowClip | typeof NO_WINDOW_CLIP,
  owner: string,
  kind: string,
  now: ClipVersions,
): unknown => {
  if (clip === NO_WINDOW_CLIP || clip.kind !== `${owner}:${kind}`) return NO_CLIP_DATA
  return versionsDiffer(clip.defVersions, now) ? OTHER_VERSION : clip.data
}

// 機能台帳 catalog の、アイテムとページのタイプの定義の版（写しに包む）
export function clipVersionsOf(catalog: {
  items: ReadonlyMap<string, { version?: number }>
  pageTypes: ReadonlyMap<string, { version?: number }>
}): ClipVersions {
  const versions: Record<string, number> = {}
  for (const defs of [catalog.items, catalog.pageTypes]) for (const [id, d] of defs) versions[id] = d.version ?? 1
  return versions
}
