package aiwire

// PanePath は、AI の会話の中のブラウザ（内蔵ブラウザ）について、matomezu のコマンドが常駐に知らせる口（POST。PaneCall に PaneMarks で答える）。
// フックが、AI がツールを動かす前と後・ターンの終わりを知らせ（会話が matomezu に参加していなくても）、更新・削除のコマンドが、鍵を全部無効にするよう頼む（PaneForget）
const PanePath = "api/ai/pane"

// PaneStep は、内蔵ブラウザについての知らせの種類
type PaneStep string

const (
	PaneToolStart PaneStep = "start"     // ツールを動かす前
	PaneToolEnd   PaneStep = "end"       // ツールが終わった（失敗した物も）
	PaneTurnEnd   PaneStep = "turn"      // ターンが終わった
	PaneInterrupt PaneStep = "interrupt" // 利用者がターンを止めた
	PaneToolHeard PaneStep = "heard"     // MCP が、呼ばれている間に訊く: その会話のツールの始まりの知らせが来ているか（PaneHeard で答える。来ていなければ、フックが動いていない）
	PaneForget    PaneStep = "forget"    // matomezu のコマンドがこれから消えるか入れ替わる（会話によらず、鍵を全部無効にする。Session は空）
)

// PaneCall は、会話 Session での知らせ。Call はツールの呼び出しの id（ツールの知らせのときだけ）
type PaneCall struct {
	Step      PaneStep `json:"step"`
	Session   string   `json:"session"`
	Host      string   `json:"host,omitempty"`      // AI のプログラムのプロセス id（会話をクリアすると、同じプロセスのまま Session が替わる）
	HostSpace string   `json:"hostSpace,omitempty"` // Host が通じる範囲の印（Host と一緒に書く。分からなければ空）
	Call      string   `json:"call,omitempty"`
	Panel     bool     `json:"panel,omitempty"`   // 横の画面を呼び出すツールか
	Touches   bool     `json:"touches,omitempty"` // 窓の中身を扱えるツールか（部品が知らないツールも）
	Opens     int      `json:"opens,omitempty"`   // そのツールが開く matomezu の番地の数
	Types     bool     `json:"types,omitempty"`   // 窓に字を入れうるツールか（押す物・部品が知らないツールも。見るだけの物は false）
	Seconds   int      `json:"seconds,omitempty"` // そのツールに掛かる長さの見積もり（秒）
}

// PaneMarks は、開く番地に 1 つずつ足す印（PaneCall の Opens の数）。
// Wait が 0 でなければ、前に止めたツールがまだ動いているかもしれないので、番地を開かせず、Wait 秒待たせる（印は無い）
type PaneMarks struct {
	Marks []string `json:"marks"`
	Wait  int      `json:"wait,omitempty"`
}

// PaneHeard は PaneToolHeard の答え: 会話が今動かしているツールの始まりの知らせを、常駐が聞いているか
type PaneHeard struct {
	Heard bool `json:"heard"`
}
