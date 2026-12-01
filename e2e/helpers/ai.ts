import { aiAuth, expect, joinedAiAuth, type Page } from "../fixtures"

// AI の入口でアクション body（action・args・on）を 1 つ行い、答え（JSON）を返す。headers を渡さなければ、参加が確定した AI（joinedAiAuth）として行う
export const aiPerform = async (
  page: Page,
  body: { action: string; args: object; on?: object },
  headers?: Record<string, string>,
  // biome-ignore lint/suspicious/noExplicitAny: 答えの JSON を、テストごとの形で読む
): Promise<any> =>
  (await page.request.post("/api/ai/perform", { headers: headers ?? (await joinedAiAuth()), data: body })).json()

// AI の入口で参加を頼み、利用者のアクションで、名前 name・鳥 bird の新しいワークルームに受け入れる。その AI として呼ぶヘッダを返す
export const joinedAiIn = async (page: Page, name: string, bird = "inko"): Promise<Record<string, string>> => {
  const joined = await page.request.post("/api/ai/join", {
    headers: aiAuth(),
    data: { ai: "claude", model: "e2e", env: "e2e", link: crypto.randomUUID(), sessionId: crypto.randomUUID() },
  })
  const { participant } = (await joined.json()) as { participant: string }
  const accepted = await page.request.post("/api/perform", {
    data: {
      actions: [
        {
          action: "@matomezu/base:participant-accept",
          args: { newWorkroom: { name, bird, palette: "orange" } },
          on: { record: participant },
        },
      ],
    },
  })
  expect(await accepted.json()).toMatchObject({ ok: true })
  return { ...aiAuth(), "X-Matomezu-Participant": participant }
}
