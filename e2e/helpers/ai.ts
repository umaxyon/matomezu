import type { Page } from "@playwright/test"
import { aiAuth, expect, joinedAiAuth } from "../fixtures"

// AI の入口でアクション body（action・args・on）を 1 つ行い、答え（JSON）を返す。headers を渡さなければ、参加が確定した AI（joinedAiAuth）として行う
export const aiPerform = async (
  page: Page,
  body: { action: string; args: object; on?: object },
  headers?: Record<string, string>,
  // biome-ignore lint/suspicious/noExplicitAny: 答えの JSON を、テストごとの形で読む
): Promise<any> =>
  (await page.request.post("/api/ai/perform", { headers: headers ?? (await joinedAiAuth()), data: body })).json()

// AI を 1 人参加させ、利用者として新しいワークルーム workroom に受け入れる。その参加者の id と、その AI として行うときのヘッダを返す
export async function joinInNewWorkroom(
  page: Page,
  workroom: { name: string; bird: string; palette?: string },
): Promise<{ participant: string; headers: Record<string, string> }> {
  const joined = await page.request.post("/api/ai/join", {
    headers: aiAuth(),
    data: { ai: "claude", model: "e2e", env: "e2e", link: crypto.randomUUID(), sessionId: crypto.randomUUID() },
  })
  const { participant } = (await joined.json()) as { participant: string }
  expect(participant).toBeTruthy()
  const accepted = await page.request.post("/api/perform", {
    data: {
      actions: [
        { action: "@matomezu/base:participant-accept", args: { newWorkroom: workroom }, on: { record: participant } },
      ],
    },
  })
  expect(await accepted.json()).toMatchObject({ ok: true })
  return { participant, headers: { ...aiAuth(), "X-Matomezu-Participant": participant } }
}

// AI を 1 人参加させ、利用者として名前 name・鳥 bird の新しいワークルームに受け入れる。その AI として行うときのヘッダを返す
export const joinedAiIn = async (page: Page, name: string, bird = "inko"): Promise<Record<string, string>> =>
  (await joinInNewWorkroom(page, { name, bird, palette: "orange" })).headers
