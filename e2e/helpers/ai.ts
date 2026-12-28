import type { Page } from "@playwright/test"
import { aiAuth, expect, joinedAiAuth } from "../fixtures"

// エンドポイント(MCP)でアクション body（action・args・on）を 1 つ行い、答え（JSON）を返す。headers を渡さなければ、参加が確定した AI（joinedAiAuth）として行う
export const aiPerform = async (
  page: Page,
  body: { action: string; args: object; on?: object },
  headers?: Record<string, string>,
  // biome-ignore lint/suspicious/noExplicitAny: 答えの JSON を、テストごとの形で読む
): Promise<any> =>
  (await page.request.post("/api/ai/perform", { headers: headers ?? (await joinedAiAuth()), data: body })).json()

// aiPerform の、宛先のページ（on.page）をエンドポイント(MCP)で読んでから、読んだ版を versions に添えて行う物（AI がページの文字を変えるときは版が要る）
export const aiWrite = async (
  page: Page,
  body: { action: string; args: object; on?: object },
  headers?: Record<string, string>,
  // biome-ignore lint/suspicious/noExplicitAny: 答えの JSON を、テストごとの形で読む
): Promise<any> => {
  const auth = headers ?? (await joinedAiAuth())
  const target = (body.on as { page?: string } | undefined)?.page
  if (!target) return aiPerform(page, body, auth)
  return aiPerform(
    page,
    { ...body, versions: { [target]: await pageVersion(page, target, auth) } } as typeof body,
    auth,
  )
}

// エンドポイント(MCP)の view（利用者の画面に出ている物）を、ステージが出るまで待ってから読む（headers を渡さなければ、参加が確定した AI として読む）
// biome-ignore lint/suspicious/noExplicitAny: 答えの JSON を、テストごとの形で読む
export async function aiView(page: Page, headers?: Record<string, string>): Promise<any> {
  const auth = headers ?? (await joinedAiAuth())
  const read = async () => (await page.request.get("/api/ai/view", { headers: auth })).json()
  await expect.poll(read).toHaveProperty("stage")
  return read()
}

// ページ id をエンドポイント(MCP)で読んだ版（headers を渡さなければ、参加が確定した AI として読む）
export async function pageVersion(page: Page, id: string, headers?: Record<string, string>): Promise<number> {
  const read = await page.request.get(`/api/ai/pages/${id}`, { headers: headers ?? (await joinedAiAuth()) })
  return ((await read.json()) as { version: number }).version
}

// AI（既定は Claude Code）として join を頼み（data は join に添える物）、参加者の id を返す
async function joinAi(page: Page, data: object): Promise<string> {
  const joined = await page.request.post("/api/ai/join", { headers: aiAuth(), data: { ai: "claude", ...data } })
  const { participant } = (await joined.json()) as { participant: string }
  expect(participant).toBeTruthy()
  return participant
}

// 参加者 participant の AI として行うときのヘッダ
const participantAuth = (participant: string) => ({ ...aiAuth(), "X-Matomezu-Participant": participant })

// AI を 1 人参加させ、利用者として新しいワークルーム workroom に受け入れる。その参加者の id と、その AI として行うときのヘッダを返す
export async function joinInNewWorkroom(
  page: Page,
  workroom: { name: string; bird: string; palette?: string },
): Promise<{ participant: string; headers: Record<string, string> }> {
  const participant = await joinAi(page, {
    model: "e2e",
    env: "e2e",
    link: crypto.randomUUID(),
    sessionId: crypto.randomUUID(),
  })
  const accepted = await page.request.post("/api/perform", {
    data: {
      actions: [
        { action: "@matomezu/base:participant-accept", args: { newWorkroom: workroom }, on: { record: participant } },
      ],
    },
  })
  expect(await accepted.json()).toMatchObject({ ok: true })
  return { participant, headers: participantAuth(participant) }
}

// AI を 1 人参加させ、利用者として名前 name・鳥 bird の新しいワークルームに受け入れる。その AI として行うときのヘッダを返す
export const joinedAiIn = async (
  page: Page,
  name: string,
  bird = "@matomezu/base:bird-kind-inko",
): Promise<Record<string, string>> =>
  (await joinInNewWorkroom(page, { name, bird, palette: "@matomezu/base:bird-palette-orange" })).headers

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
  options: { bird?: string; ai?: string; aiUi?: string; ids?: string[]; now?: string } = {},
): Promise<{ participant: string; room: string; headers: Record<string, string> }> {
  const { bird = "@matomezu/base:bird-kind-buncho", aiUi, ids, now } = options
  const participant = await joinAi(page, {
    model: "opus-5",
    env: "wsl-linux",
    sessionName: name,
    link: `link-${name}`,
    sessionId: `s-${name}`,
    ...(options.ai ? { ai: options.ai } : {}),
    ...(aiUi ? { aiUi } : {}),
  })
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
  return { participant, room, headers: participantAuth(participant) }
}

const longId = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{64})$/
const idHead = /^[0-9a-f]{8}$/

// エンドポイント(MCP)の答え answer の中の id の頭（8 文字の値とキー）を、画面の口（/api/data・/api/books-for-test）で読める完全な id に戻した物。
// AI の答えの id を、画面の口や画面のデータと比べるテストのため。頭が 1 つの id に決まらない物は、そのまま
export async function fullIds<T>(page: Page, answer: T): Promise<T> {
  const known: string[] = []
  const collect = (v: unknown) => {
    if (typeof v === "string") {
      if (longId.test(v)) known.push(v)
    } else if (Array.isArray(v)) {
      v.forEach(collect)
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        collect(k)
        collect(x)
      }
    }
  }
  collect(await (await page.request.get("/api/data")).json())
  collect(await (await page.request.get("/api/books-for-test")).json())
  const full = (s: string) => {
    if (!idHead.test(s)) return s
    const hits = new Set(known.filter(id => id.startsWith(s)))
    return hits.size === 1 ? [...hits][0] : s
  }
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return full(v)
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [full(k), walk(x)]))
    return v
  }
  return walk(answer) as T
}

// 窓が利用者の設定に言語を書くまで待つ
export const langWritten = async (page: Page, pack: string) =>
  expect
    .poll(async () => await (await page.request.get("/api/ai/settings", { headers: await joinedAiAuth() })).text())
    .toContain(pack)

// 利用者として、ワークフローの守り「AI に画面を開かせず、郵便で場所を知らせる」を Off にする（AI の show を通す）。
// 守りは全プロジェクト共通の設定で、保存にはプロジェクトが要るので、プロジェクトを作って保存し、そのプロジェクトは閉じて消す
export async function allowAiShow(page: Page) {
  const added = await userPerform<{ project: string }>(page, "@matomezu/taskboard:project-add", { name: "P" })
  const project = added.result?.project as string
  const saved = await userPerform(page, "@matomezu/workflow:workflow-save", {
    project,
    change: { kind: "guard", guard: "showByMail", on: false },
  })
  expect(saved.ok, JSON.stringify(saved)).toBe(true)
  await userPerform(page, "@matomezu/taskboard:project-close", {}, { record: project })
  const removed = await userPerform(page, "@matomezu/taskboard:project-remove", {}, { record: project })
  expect(removed.ok, JSON.stringify(removed)).toBe(true)
}
