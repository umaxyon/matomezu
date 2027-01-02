// 利用者と、知らせを送る相手の役: 参加の受け入れと退室を試しの常駐で行い、相手のワークルーム tester として文を送って返信を受け取る
import { User } from "../../follow/tool/user"

export class EnvUser extends User {
  private got = ""

  async start(): Promise<void> {
    await this.prepare("環境の確かめ")
    await this.addTester()
  }

  async requested(): Promise<string | undefined> {
    return (await this.look()).requested
  }

  async remove(participant: string): Promise<void> {
    await this.act("@matomezu/base:participant-remove", {}, { record: participant })
  }

  // 参加中の参加者の id（ワークルームの一覧の元のレコード）
  async joined(participant: string): Promise<boolean> {
    const all = Object.values((await this.data()).records["@matomezu/base:participant"] ?? {}) as { id: string; state: string }[]
    return all.some(p => p.id === participant && p.state === "joined")
  }

  // tester として常駐を呼ぶ。tester に届いた文は、返事のヘッダに付いて来る
  private async poll(): Promise<{ workrooms?: { name: string; alive?: string }[] }> {
    const res = await fetch(`${this.r.url}/api/ai/workrooms`, {
      headers: { Authorization: `Bearer ${this.r.token}`, "X-Matomezu-Participant": this.tester },
    })
    this.got += decodeURIComponent((res.headers.get("X-Matomezu-Notice") ?? "").replaceAll("+", " "))
    return (await res.json()) as { workrooms?: { name: string; alive?: string }[] }
  }

  // tester に、合言葉 code の入った文が届いたか
  async replied(code: string): Promise<boolean> {
    await this.poll()
    return this.got.includes(code)
  }

  // 参加者の AI のプログラムが、ツールの許可を利用者に求めているか（画面の参加者の行に出る印）
  async asking(participant: string): Promise<boolean> {
    return (await this.data()).participantLive?.[participant]?.askingPermission ?? false
  }

  // dev_work の AI が動いているか
  async alive(): Promise<boolean> {
    return (await this.poll()).workrooms?.find(w => w.name === "dev_work")?.alive === "alive"
  }
}
