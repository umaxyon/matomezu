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

// 利用者の入口（/api/perform）でアクション action を 1 つ行い、答え（JSON。result の形は R）を返す。options の lang・now（行う時刻）・ids（作る物に付ける id の並び）は、渡したときだけ添える
export async function userPerform<R = Record<string, string>>(
  page: Page,
  action: string,
  args: object,
  on?: object,
  options: { lang?: string; now?: string; ids?: string[] } = {},
): Promise<{ ok: boolean; reason?: string; result?: R }> {
  const res = await page.request.post("/api/perform", {
    data: { actions: [{ action, args, ...(on ? { on } : {}), ...options }] },
  })
  return res.json()
}

// AI を 1 人参加させ（セッション名 name。セッション id を運ぶ AI なので、受け入れた直後から準備中でない）、利用者として名前 name・鳥 bird の
// 新しいワークルームを足して受け入れる。aiUi は MCP が添える AI の UI、ids はワークルームに付ける id、now はワークルームを足して受け入れる時刻。
// 参加者の id・ワークルームの id と、その AI として行うときのヘッダを返す
export async function joinParticipant(
  page: Page,
  name: string,
  options: { bird?: string; aiUi?: string; ids?: string[]; now?: string } = {},
): Promise<{ participant: string; room: string; headers: Record<string, string> }> {
  const { bird = "buncho", aiUi, ids, now } = options
  const joined = await page.request.post("/api/ai/join", {
    headers: aiAuth(),
    data: {
      ai: "claude",
      model: "opus-5",
      env: "wsl-linux",
      sessionName: name,
      link: `link-${name}`,
      sessionId: `s-${name}`,
      ...(aiUi ? { aiUi } : {}),
    },
  })
  const { participant } = (await joined.json()) as { participant: string }
  expect(participant).toBeTruthy()
  const made = await userPerform(page, "@matomezu/base:workroom-add", { name, bird }, undefined, {
    lang: "ja",
    ids,
    now,
  })
  const room = made.result?.workroom ?? ""
  const accepted = await userPerform(
    page,
    "@matomezu/base:participant-accept",
    { workroom: room },
    { record: participant },
    { lang: "ja", now },
  )
  expect(accepted, JSON.stringify(accepted)).toMatchObject({ ok: true })
  return { participant, room, headers: { ...aiAuth(), "X-Matomezu-Participant": participant } }
}
