package aiwire

// 部品の食い違い（AI ごとの部品が、それを動かす matomezu より新しい）の中身と、AI に伝える文。セッションごとに 1 度だけ伝える覚えは server/part_mismatch.go

import "fmt"

// NoticeHead は、matomezu が AI に届ける文の頭（起こす知らせ・常駐メッセージ・キャンセルの知らせ・リフレッシュリクエストの文、部品の食い違いの文など）
const NoticeHead = "matomezu: "

// PartMismatch は、AI ごとの部品が、それを動かす matomezu より新しい事の中身（talked の partMismatch）
type PartMismatch struct {
	Program     string `json:"program"`               // 部品を入れた AI のプログラムの名前（Claude Code など）
	PartVersion string `json:"partVersion,omitempty"` // 部品の版（読めなければ空）
	Exe         string `json:"exe"`                   // 部品の行を動かした matomezu の実行ファイル
	Version     string `json:"version"`               // その matomezu の版
	Dev         bool   `json:"dev,omitempty"`         // その matomezu が開発用の物（matomezu update で上げられない）
	Remove      string `json:"remove"`                // 部品を外すコマンド（いくつもあれば「` and `」でつなぐ。両端は Text が囲む）
	Failed      string `json:"failed,omitempty"`      // その matomezu が動かせなかった部品の行（読み飛ばして動いたなら空）
}

// Text は、AI に伝える文（AI が利用者に、利用者の言語で伝え、直し方を示す）
func (m PartMismatch) Text() string {
	part := "the matomezu plugin of " + m.Program
	if m.PartVersion != "" {
		part += " (version " + m.PartVersion + ")"
	}
	self := fmt.Sprintf("the matomezu that runs it (%s, version %s)", m.Exe, m.Version)
	what := fmt.Sprintf(NoticeHead+"%s is newer than %s, so some of matomezu's features do not work.", part, self)
	if m.Failed != "" {
		what = fmt.Sprintf(NoticeHead+"%s is newer than %s, and that matomezu could not run `%s`, so matomezu does not work in this conversation.", part, self, m.Failed)
	}
	update := fmt.Sprintf("update that matomezu (`%s update`)", m.Exe)
	if m.Dev {
		update = "build that matomezu again from its repository"
	}
	return what + " Tell the user, in the user's language, what happened and how to fix it: " + update + ", or remove the plugin (`" + m.Remove + "`)."
}
