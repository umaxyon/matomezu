// 用語提案郵便: プロジェクトの確かめ待ちの用語提案が 0 から増えた時に、term-propose が 1 通足す。行き先は用語集のページ。アクションは乗らない
import { z } from "zod"
import { kit } from "./kit"

// 郵便に並べる語の数の上限
export const MAIL_WORDS_MAX = 10

const PROPS = z.strictObject({
  count: z.number().int().min(1), // 出した語の数
  words: z.array(z.string()).max(MAIL_WORDS_MAX),
})
type TermProposalMailProps = z.output<typeof PROPS>

export const TERM_PROPOSAL_MAIL = kit.defineMail({
  id: "term-proposal-mail",
  title: "Term proposals",
  aiDescription: `A term proposal mail: it comes to the user by itself when ${kit.name("term-propose")} gives a project its first terms to decide. You do not send it.`,
  props: PROPS,
  aiBrief: (p: TermProposalMailProps) => `${p.count} terms proposed`,
  shown: {
    title: (p: TermProposalMailProps, t) => t(kit.message("Term proposals: {count}"), { count: p.count }),
    body: (p: TermProposalMailProps) => `${p.words.join("\n\n")}${p.count > p.words.length ? "\n\n…" : ""}`,
  },
})
