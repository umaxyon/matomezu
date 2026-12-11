// リフレッシュを頼むアクション（refresh-ask）: 利用者が、ワークルームに入っている参加者の AI に、切りのよい所でノートを直して会話のクリアか会話のコンパクト（args.mode）を頼むよう頼む。
// 頼みは matomezu ペイロードで送り、AI がリフレッシュリクエストのアクションを使う。従うか・いつかは AI 次第で、頼みの行く末は追わない。
// 送り先は参加者まで名指すので、画面を開いた後にワークルームの AI が入れ替わっていれば、届かずに断られる

import { z } from "zod"
import { REFRESH_CLEAR, REFRESH_COMPACT, REFRESH_MODES, type RefreshMode } from "../../../core/def/action"
import { idRef } from "../../../core/id-ref"
import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { REFRESH_REQUEST } from "./refresh-request"
import { WORKROOM } from "./workroom"

// 頼まれた AI に送る文（AI に見せる英語）。やり方 mode を refresh-request の mode で頼ませる
const refreshAskText = (mode: RefreshMode) =>
  mode === REFRESH_COMPACT
    ? `At a good point in your work, bring your workroom's notes up to date and have your conversation compacted with the action ${REFRESH_REQUEST.id} with mode ${REFRESH_COMPACT} (not cleared).`
    : `At a good point in your work, bring your workroom's notes up to date and have your conversation cleared with the action ${REFRESH_REQUEST.id}.`

export const REFRESH_ASK = kit.defineAction({
  id: "refresh-ask",
  aiDescription:
    "Ask the AI of participant args.participant in the workroom named by on.record to bring its workroom's notes up to date and have its conversation cleared (mode clear, the default) or compacted (mode compact) at a good point (only the user). Refused when that participant is not in that workroom.",
  title: "Send the instruction to reduce the context",
  target: WORKROOM.id,
  userOnly: true,
  args: z.strictObject({ participant: idRef(z.string().min(1)), mode: z.enum(REFRESH_MODES).optional() }),
  run: (now, args) =>
    now === NO_RECORD
      ? { declined: "name the workroom of the participant with on.record" }
      : {
          next: now,
          result: {},
          payloads: [
            {
              to: { workroom: now.name, participant: args.participant },
              text: refreshAskText(args.mode ?? REFRESH_CLEAR),
            },
          ],
        },
})
