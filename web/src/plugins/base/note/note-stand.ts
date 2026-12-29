// AI に伝えるスタンドの状態: 書いている伝言・タブ・送り先

import type { Anchors } from "../../../core/annotation"
import type { ImageBatch } from "../image-attach/image-batch"
import { kit } from "../kit"
import { NEW_NOTE } from "./ids"
import type { NoteOn } from "./note-on"
import type { NoteRequest } from "./request"

// 近くのスタンドで書いている伝言（スクリーンごとに 1 つ。ブックのデータには入れない）: 付く所 on と、何を開いているか note。
// 新しく書く伝言（note が NEW_NOTE）は、付ける先 anchors（スタンドは最後の物のそばに出す。全部消えれば閉じる）・選んだ送り先 workroom（まだ選んでいなければ NO_RECIPIENT）・書いている文 text・
// 添えた画像 images（無ければ無し）・読んだら消すか removeOnRead（開いたときはいつもオン）と、
// スパンを選んだときのそのフィールドの字 texts（フィールド → 字。書いている間に字が変われば、スパンをその字から今の字へ写す。newNoteAnchors）を持ち、
// 付けた伝言は、書き直している文 text と画像の並び images（直していなければ無い）だけを持つ。開いたページを離れても持ち続け、戻ると同じスタンドを出す
// （同じページを 2 つのステージで開いていれば、カレントのステージに出す）。
// putting は、このスタンドで置いている最中の画像のまとまり（無ければ無し）。ある間は送れない
export type NoteStandState = { on: NoteOn; putting?: readonly ImageBatch[] } & (
  | {
      note: typeof NEW_NOTE
      anchors: Anchors
      texts: Readonly<Record<string, string>>
      workroom: string
      text: string
      quote?: string // 四角で囲んだ字の引用（text の書き始め。text がこのままの間は、マークでも示せる）
      images?: readonly string[]
      removeOnRead: boolean
      landed?: string
      tab?: NoteTab
      first?: string | undefined // 決まっている初めの送り先（スタンドが書いておく。この送り先へ送っても、覚えた送り先を変えない）
      request?: NoteRequest // 添える依頼アクション（args は決まった引数と、利用者が選んだ引数。おまかせの物は無い）
      noBird?: true // 送り先の鳥を出さない（付ける物のそばが狭いとき）
    }
  | { note: string; text?: string; images?: readonly string[] }
)
export const NOTE_STAND = kit.definePluginStateOf<NoteStandState>()({ id: "note-stand", scope: "screen" })

// 新しく書く伝言のスタンドのタブ: 管理者経由（送り先は管理者。ワンタッチ操作は管理者への伝言）と個別指示（送り先を選ぶ。ワンタッチ操作はアクションを行う）。
// 開いたときは選んでおらず（tab が無い）、スタンドが、管理者がいれば管理者経由、いなければ個別指示を選んでいるものとして出し、それを tab に書いておく
export const NOTE_TABS = ["admin", "direct"] as const
export type NoteTab = (typeof NOTE_TABS)[number]
export const shownTab = (tab: NoteTab | undefined, hasAdmin: boolean): NoteTab => tab ?? (hasAdmin ? "admin" : "direct")

// 送り先をまだ選んでいない値（スタンドが、選べる行の先頭を選んでいるものとして出す）
export const NO_RECIPIENT = ""

// この窓で前に選んだ送り先（「AIに伝える」を開いたときに選んでおく。選び直したときと、付けたときに書く）
export const NOTE_LAST_RECIPIENT = kit.definePluginStateOf<string>()({ id: "note-last-recipient", scope: "window" })

export type NewNoteState = Extract<NoteStandState, { note: typeof NEW_NOTE }>

// スタンド stand で、画像のまとまり batch を置き始めた（running が真）か、置き終えたあとの状態。置き終えたのが、このスタンドで置き始めた物でなければ変えない
export function withImageBatch(stand: NoteStandState, batch: ImageBatch, running: boolean): NoteStandState {
  const { putting = [], ...rest } = stand
  if (running) return { ...stand, putting: [...putting, batch] }
  if (!putting.includes(batch)) return stand
  const left = putting.filter(b => b !== batch)
  return (left.length > 0 ? { ...rest, putting: left } : rest) as NoteStandState
}

// 新しく書く伝言か
export const isNewNote = (stand: NoteStandState): stand is NewNoteState => stand.note === NEW_NOTE

// 個別指示のタブで選んでいるものとする送り先: 選んだワークルームが在ればそれ（空室でも）、選んでいないか無くなったら、空室でない先頭のワークルーム、それも無ければ先頭のワークルーム（無ければ NO_RECIPIENT）。
// rooms はワークルームの id（並べる順）、occupied はそのうち空室でない物。スタンドは、これを送り先に書いておく（送るコマンドは書いてある送り先で送る。空室には伝言を付けられない）
export const shownRecipient = (workroom: string, rooms: readonly string[], occupied: readonly string[]): string =>
  rooms.includes(workroom) ? workroom : (occupied[0] ?? rooms[0] ?? NO_RECIPIENT)
