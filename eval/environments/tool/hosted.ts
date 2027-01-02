// GitHub が貸す機械か。窓に打つ部品はふだんの画面にも打ててしまうので、この機械の外では始めない
export const hosted = (env: Record<string, string | undefined> = process.env): boolean =>
  env.GITHUB_ACTIONS === "true" && env.RUNNER_ENVIRONMENT === "github-hosted"

export function needHosted(): void {
  if (!hosted()) throw new Error("Windows と Mac の窓に打つ道具は、GitHub の機械の上でだけ動かす")
}
