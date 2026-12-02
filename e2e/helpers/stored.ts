import type { APIRequestContext } from "@playwright/test"

// 置いてあるブックの全部（並びにページとバインダの中身ごと持つ形。ゴミ箱のブックも。テストの用意の口が組んで返す）
// biome-ignore lint/suspicious/noExplicitAny: 読んだ JSON を、テストごとの形で読む
export const storedBooks = async (request: APIRequestContext): Promise<any[]> =>
  (await (await request.get("/api/books-for-test")).json()).books

// 置いてあるブック id（無ければ undefined）
export const storedBook = async (request: APIRequestContext, id: string) =>
  (await storedBooks(request)).find(b => b.id === id)

// 置いてあるレコードのうち、種類 subject の物の全部を、レコードの id から引く形で
// biome-ignore lint/suspicious/noExplicitAny: 読んだ JSON を、テストごとの形で読む
export const storedRecordTable = async <R = any>(
  request: APIRequestContext,
  subject: string,
): Promise<Record<string, R>> =>
  ((await (await request.get("/api/data")).json()).records as Record<string, Record<string, R>>)[subject] ?? {}

// 置いてあるレコードのうち、種類 subject の物の全部
// biome-ignore lint/suspicious/noExplicitAny: 読んだ JSON を、テストごとの形で読む
export const storedRecords = async <R = any>(request: APIRequestContext, subject: string): Promise<R[]> =>
  Object.values(await storedRecordTable<R>(request, subject))

// 参加者 id ごとの、最後に呼ばれた時刻（呼ばれていない参加者は無い）
export const storedParticipantCalls = async (request: APIRequestContext): Promise<Record<string, string>> =>
  (await (await request.get("/api/data")).json()).participantCalls ?? {}

// 置いてあるページ id の版（無ければ undefined。ページを変えるたびに 1 つ上がる）
export const storedPageVersion = async (request: APIRequestContext, id: string): Promise<number | undefined> =>
  ((await (await request.get("/api/data")).json()).pages as { id: string; version: number }[]).find(p => p.id === id)
    ?.version

// ゴミ箱の直下の物 id を、ゴミ箱に入れた時刻（ゴミ箱の直下に無ければ undefined）
export const storedTrashedAt = async (request: APIRequestContext, id: string): Promise<string | undefined> => {
  const folders = (await (await request.get("/api/data")).json()).folders as {
    id: string
    folder: { lineup: { id: string; trashed?: string }[] }
  }[]
  return folders.find(f => f.id === "library-trash")?.folder.lineup.find(r => r.id === id)?.trashed
}
