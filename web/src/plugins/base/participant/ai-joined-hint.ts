// 参加した AI に、AI に見せるアクションの使い方として参加を伝える文で先に伝えたい事（アクションの定義の aiJoinedHint）を集める。
// 作業机の forAi（参加を伝える文に続く。my-workdesk.ts）につなぐ
import type { CoreCatalog } from "../../../core/core-catalog"

declare module "../../../core/catalog" {
  interface ActionExtras {
    // 参加した AI に、このアクションの使い方として参加を伝える文で先に伝えたい事（英語。例: 利用者に問うときはこのアクションで問う）。
    // AI のプログラム固有の名前は書かない。書かなくてよい。AI に見せないアクション（userOnly・receives が undelivered）に書いても出さない
    aiJoinedHint?: string
  }
}

// 機能台帳 catalog の、AI に見せるアクションの aiJoinedHint を、機能台帳の並びの順につないだ文（無ければ空）
export const aiJoinedHintsIn = (catalog: CoreCatalog): string =>
  [...catalog.actions.values()]
    .flatMap(a => (a.aiJoinedHint && !a.userOnly && a.receives !== "undelivered" ? [a.aiJoinedHint] : []))
    .join(" ")
