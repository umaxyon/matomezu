// 入れる・更新する・取り外すで利用者の設定が変わらないかの調べ（../settings-watch.ts）を流し、版を出せない訳にする
import { CHANGED_EXIT } from "../settings-watch/files"

type Watched = { code: number | null; out: string }

export async function watchSettings(repo: string): Promise<Watched> {
  const p = Bun.spawn([process.execPath, "scripts/settings-watch.ts"], { cwd: repo, stdout: "pipe", stderr: "pipe" })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  return { code, out: `${out}${err}`.trim() }
}

/** 版を出せない訳。変わらなければ undefined */
export function settingsProblem({ code, out }: Watched): string | undefined {
  if (code === 0) return undefined
  const why =
    code === CHANGED_EXIT
      ? "matomezu を入れる・更新する・取り外すと、利用者の pnpm・npm・bun の設定が変わる"
      : "matomezu を入れる・更新する・取り外すと利用者の設定が変わるかを、調べられなかった"
  return `${why}（scripts/settings-watch.ts）:\n${out}`
}
