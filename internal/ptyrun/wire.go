package ptyrun

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// matomezu run（Run）と、その中の AI のプログラムのフック・渡すコマンドとのやり取り。
// matomezu run は、置き場（利用者だけが触れるフォルダ。cmd/matomezu が渡す）に自分のプロセス id の名前でソケットを置いて待つ。中のプロセスは、親をたどって当たったプロセス id の
// ソケットを使う（AI のプログラムは MCP に環境変数を継がないことがあり、共有の常駐の下のプロセスに継がれることもあるので、環境変数では渡さない）。
// 1 本の接続で 1 往復（1 行の JSON）

// Options は、matomezu run を使う側（AI の種類を知る側）が差し込む物
type Options struct {
	// Noted は、中のフックが出来事を知らせるたびに呼ぶ（出来事 event・セッション id session・AI のプログラムのプロセス id host。分からない物は空）
	Noted func(event Event, session, host string)
	// Reopened は、AI のプログラム（プロセス id host）が開き直した前の会話のセッション id を調べる（無い・決まらないなら空）。
	// 中の MCP が起動を知らせ（セッション id の無い出来事）、フックの知らせがまだ無いときに、Noted より先に呼ぶ。nil なら調べない
	Reopened func(host string) string
	// Clears は、中の AI のプログラムの会話を空にするコマンド（利用者がこれを送ったあとは、起こす知らせを新しい会話に打つ）
	Clears []string
	// Keeps は、中の AI のプログラムの会話を替えないコマンド（利用者がこれを送っても、どの会話かを忘れない。開いた画面は PromptShown で閉じたのを見る）。
	// PromptShown が nil なら使わない
	Keeps []string
	// PromptShown は、利用者の端末に出ている画面の行 rows（上から）から、空の CLIプロンプトが出ていて、ほかの画面が開いていないかを読む。
	// nil なら画面を写さず、キーとフックだけで打ってよいかを決める
	PromptShown func(rows []string) bool
	// InterruptIdles は、中の AI のプログラムが、割り込まれたターンの終わりにフックを出さないか（真なら、ターンが動いている間に Esc か Ctrl+C を押したあと、
	// 空の CLIプロンプトが画面に出たら、ターンが終わったと見る。PromptShown が nil なら使わない）
	InterruptIdles bool
	// ManyConversations は、中の AI のプログラムが、いくつもの会話を同時に動かすか（真なら、前に出ていない会話のフックで、文を打つ会話を取り違えない）
	ManyConversations bool
	// Watches は、使う側が中の AI のプログラムの起こす知らせの watch を持つか（Hello で CanWatch と答える）
	Watches bool
	// Notice は、中の AI のプログラムが書いた端末の知らせ（OSC 9）の本文を、出来事に読み替える（許可を求めた知らせなら EventAsk）。
	// nil なら知らせは素通しする。nil でなければ、知らせは利用者の端末からフォーカスが外れているときだけ書く
	// （AI のプログラムは、フォーカスによらず OSC 9 で知らせを書くように起動する）
	Notice func(body string) Event
	// Answered は、利用者が、許可を求めている AI のプログラムの問いに答えるキーを押すたびに呼ぶ（許した・断ったは分からない。session は今の会話のセッション id、
	// 分からなければ空）。キーを読むのを止めないよう、別の goroutine で呼ぶ。nil なら呼ばない
	Answered func(session string)
	// Newline は、文の改行を、中の AI のプログラムにどのキーで打つか（貼り付けの括弧が届かない OS だけで使う。空なら改行のまま書く）
	Newline Newline
	// Replaced は、matomezu run を動かす本体が、起動したあとに入れ替わったか（Hello で答える。中の MCP が、自分の本体と合わせて常駐に添える。nil なら答えない）
	Replaced func() bool
}

// Newline は、AI のプログラムのCLIプロンプトで改行になるキー
type Newline string

// NewlineShiftEnter は、Shift+Enter で改行する
const NewlineShiftEnter Newline = "shift-enter"

// request は、matomezu run に送る 1 行。Event・Text・Hello のどれか
type request struct {
	Event   Event  `json:"event,omitempty"`
	Host    string `json:"host,omitempty"` // Event を知らせたフックがたどった AI のプログラムのプロセス id（分からなければ空）
	Turn    string `json:"turn,omitempty"` // Event のターンの id（分からなければ空）。Hello では、フックを聞いたかを訊くターンの id
	Text    string `json:"text,omitempty"`
	Session string `json:"session,omitempty"`
	Clear   string `json:"clear,omitempty"`   // Text の前に打つ、会話を空にするコマンド（空なら空にしない）
	ClearMs int    `json:"clearMs,omitempty"` // Clear を打ってから Text を打つまでに置く間（ミリ秒）
	// ClearRefused は、Clear が断られたときに AI のプログラムが書く文（空なら断られたかを確かめない）
	ClearRefused string `json:"clearRefused,omitempty"`
	After        int    `json:"after,omitempty"` // Clear を打つのは、このプロセス id のプロセスが終わってから（0 なら待たない）
	// Compact は、Clear が会話のコンパクトのコマンド（Text は無く、会話は同じセッションのまま。打ったあと、EventCompacted を CompactMs まで待つ）
	Compact   bool `json:"compact,omitempty"`
	CompactMs int  `json:"compactMs,omitempty"`
	Hello     bool `json:"hello,omitempty"`
}

// reply は、matomezu run の答え
type reply struct {
	Result   Result `json:"result,omitempty"`
	Can      []Can  `json:"can,omitempty"`      // Hello への答え
	Pending  bool   `json:"clearing,omitempty"` // Hello への答え: 会話のクリアかコンパクトの頼みを待っている
	Away     bool   `json:"away,omitempty"`     // Hello への答え: 利用者の端末からフォーカスが外れている
	Replaced bool   `json:"replaced,omitempty"` // Hello への答え: matomezu run の本体が、起動したあとに入れ替わった
	Missed   bool   `json:"missed,omitempty"`   // Turn のある Hello への答え: そのターンのフックを 1 つも聞いていない
}

// HelloReply は、Hello の答え
type HelloReply struct {
	Can     []Can // できる事
	Pending bool  // 会話のクリアかコンパクトの頼み（TypeAfterClear・TypeCompact）を受けて、まだ済んでいない（下書きが消えるのを待っている・会話のコンパクトが済むのを待っているなど）
	// Away は、利用者の端末からフォーカスが外れている（端末がフォーカスの知らせを送ったときだけ分かる。分からない・この答えを知らない古い run は偽）
	Away bool
	// Replaced は、matomezu run の本体が、起動したあとに入れ替わった（matomezu run は長く動くので、古い本体のまま残る。この答えを知らない古い run は答えない）
	Replaced bool
}

// Can は、matomezu run ができる事（Hello で訊く。matomezu run は長く動くので、中のフックや MCP より古い版のことがある）
type Can string

const (
	CanClear Can = "clear" // 会話を空にしてから文を打てる
	CanWatch Can = "watch" // 中の AI のプログラムの起こす知らせの watch を、matomezu run が持つ
	// CanCompact は、会話のコンパクトのコマンドを打ち、済むまで待てる（TypeCompact）
	CanCompact Can = "compact"
)

// Result は、文を打つ頼みの結果
type Result string

const (
	Delivered Result = "delivered" // 打って送り、ターンが始まった
	// Unstarted は、打って送ったが、StartWait のうちに話しかけのフックが来なかった（AI のプログラムが、フックの来ない選ぶ画面などに文を捨てた見込み）。
	// 打ち直さない（Enter を重ねると、その画面の選択を押してしまう）。ターンが動いていると見たままにし、次のターンの終わりまで次の頼みを打たない
	Unstarted Result = "unstarted"
	Held      Result = "held"     // 待っても打てなかった（入力を待っていない・下書きがある）
	Absent    Result = "absent"   // その会話はここに無い
	Accepted  Result = "accepted" // 会話を空にしてから打つ頼みを受けた（打つのは裏で）
)

// TypeWait は、matomezu run が文を打てるようになるのを待つ上限（StartWait と足して、渡すコマンドの持ち時間より短く。会話を空にしてから打つ頼みは上限なしで待つ）
const TypeWait = 20 * time.Second

// BusyWait は、ターンが動いているか許可を求めている間、matomezu run が打てるようになるのを待つ上限。TypeWait まで待つと、その間の知らせを呼び出しの返事に載せられない。
// 0 にしない: ターンの終わりのフックは、常駐に知らせてから matomezu run に知らせるので、常駐が流した知らせが先に届く
const BusyWait = 2 * time.Second

// StartWait は、文を打ってから、ターンが始まったと話しかけのフックが知らせるのを待つ上限
const StartWait = 5 * time.Second

// Notify は、ソケット socket の matomezu run に、フックの出来事 event（セッション id session、ターンの id turn、AI のプログラムのプロセス id host）を知らせる
func Notify(ctx context.Context, socket string, event Event, session, turn, host string) error {
	_, err := roundTrip(ctx, socket, request{Event: event, Session: session, Turn: turn, Host: host})
	return err
}

// TurnMissed は、ソケット socket の matomezu run が、ターン turn のフックを 1 つも聞いていないか（AI のプログラムがフックを動かしていない）。
// 答えない・分からない（この問いを知らない古い run も）なら偽
func TurnMissed(ctx context.Context, socket, turn string) bool {
	got, err := roundTrip(ctx, socket, request{Hello: true, Turn: turn})
	return err == nil && got.Missed
}

// Hello は、ソケット socket の matomezu run ができる事と、会話を空にする頼みを待っているか
func Hello(ctx context.Context, socket string) (HelloReply, error) {
	got, err := roundTrip(ctx, socket, request{Hello: true})
	return HelloReply{Can: got.Can, Pending: got.Pending, Away: got.Away, Replaced: got.Replaced}, err
}

// Command は、会話のクリアかコンパクトのコマンドの打ち方
type Command struct {
	Line    string        // 打つコマンド
	Refused string        // Line が断られたときに AI のプログラムが書く文（空なら断られたかを確かめない）
	Wait    time.Duration // Line を打ってから、断りが出ないかを見る間
}

// Clear は、会話のクリアのやり方（Command の Wait のうちに断りが出なければ、空にしたと見て、新しい会話への文を打つ）
type Clear struct {
	Command
}

// Compact は、会話のコンパクトのやり方
type Compact struct {
	Command
	Most time.Duration // 断られなかったあと、会話のコンパクトが済んだ知らせ（EventCompacted）を待つ上限。待つ間は、ほかの文を打たない
}

// TypeCompact は、ソケット socket の matomezu run に、セッション id session の会話が入力を待ったら、会話のコンパクトのコマンド compact.Line を打つよう頼む。
// 打つ時・断られたときは TypeAfterClear と同じ（プロセス id after のプロセスが終わってから打ち、断られたら打ち直す）。matomezu run は受けたらすぐ答え、裏で打つ（済んだかは答えない）
func TypeCompact(ctx context.Context, socket, session string, compact Compact, after int) error {
	got, err := roundTrip(ctx, socket, request{Session: session, Clear: compact.Line, ClearMs: int(compact.Wait / time.Millisecond), ClearRefused: compact.Refused, Compact: true, CompactMs: int(compact.Most / time.Millisecond), After: after})
	if err != nil {
		return err
	}
	if got.Result != Accepted {
		return errors.New("not accepted: " + string(got.Result))
	}
	return nil
}

// TypeAfterClear は、ソケット socket の matomezu run に、セッション id session の会話が入力を待ったら、会話を空にするコマンド clear.Line を打ち、
// 間 clear.Wait を置いてから、新しい会話に文 text を打つよう頼む。matomezu run は受けたらすぐ答え、裏で打つ（打てたかは答えない）。
// clear.Line は、プロセス id after のプロセスが終わってから打つ（ターンの終わりのフックは、AI のプログラムがターンを終える前に走り、ターンの中では会話を空にできない。0 なら待たない）。
// 間のうちに clear.Refused が書かれたら、まだターンの中だったと見て打ち直し、何度も断られたら text は打たない
func TypeAfterClear(ctx context.Context, socket, session string, clear Clear, text string, after int) error {
	got, err := roundTrip(ctx, socket, request{Text: text, Session: session, Clear: clear.Line, ClearMs: int(clear.Wait / time.Millisecond), ClearRefused: clear.Refused, After: after})
	if err != nil {
		return err
	}
	if got.Result != Accepted {
		return errors.New("not accepted: " + string(got.Result))
	}
	return nil
}

// Type は、ソケット socket の matomezu run に、セッション id session の会話へ文 text を打つよう頼む
func Type(ctx context.Context, socket, session, text string) (Result, error) {
	got, err := roundTrip(ctx, socket, request{Text: text, Session: session})
	if err != nil {
		return "", err
	}
	switch got.Result {
	case Delivered, Unstarted, Held, Absent:
		return got.Result, nil
	}
	return "", errors.New("unknown answer: " + string(got.Result))
}

func roundTrip(ctx context.Context, socket string, req request) (reply, error) {
	conn, err := (&net.Dialer{}).DialContext(ctx, "unix", socket)
	if err != nil {
		return reply{}, err
	}
	defer conn.Close()
	if d, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(d)
	}
	b, err := json.Marshal(req)
	if err != nil {
		return reply{}, err
	}
	if _, err := conn.Write(append(b, '\n')); err != nil {
		return reply{}, err
	}
	line, err := bufio.NewReader(conn).ReadBytes('\n')
	if err != nil {
		return reply{}, err
	}
	var got reply
	if err := json.Unmarshal(line, &got); err != nil {
		return reply{}, err
	}
	return got, nil
}

// SocketPath は、置き場 dir の、プロセス id pid の matomezu run のソケットのパス
func SocketPath(dir string, pid int) string {
	return filepath.Join(dir, strconv.Itoa(pid)+socketExt)
}

// socketExt は、ソケットのファイル名の後ろ
const socketExt = ".sock"

// SocketPid は、ソケットのパス socket の matomezu run のプロセス id（SocketPath の名前でなければ 0）
func SocketPid(socket string) int {
	name, ok := strings.CutSuffix(filepath.Base(socket), socketExt)
	if !ok {
		return 0
	}
	pid, err := strconv.Atoi(name)
	if err != nil || pid <= 0 {
		return 0
	}
	return pid
}

// FindSocket は、置き場 dir で、親の列 ancestors（近い順のプロセス id）のうち、つながる matomezu run のソケットがある最初の物のパス（無ければ空）。
// 置き場が自分の物で、ほかの利用者が触れないときだけ探す。つながらないソケット（matomezu run が片付けずに終わった残り）は飛ばす
func FindSocket(dir string, ancestors func() []int) string {
	if dir == "" || ownDir(dir) != nil {
		return ""
	}
	for _, pid := range ancestors() {
		path := SocketPath(dir, pid)
		if st, err := os.Lstat(path); err != nil || st.Mode()&os.ModeSocket == 0 {
			continue
		}
		conn, err := net.DialTimeout("unix", path, time.Second)
		if err != nil {
			continue
		}
		_ = conn.Close()
		return path
	}
	return ""
}

// Outside は、置き場 dir と、根までたどれた親の列 ancestors から、matomezu run の外だと言い切れるか。
// 置き場を確かめられない・親の名前のソケットがある（つながらなくても）なら、言い切れないとして偽
func Outside(dir string, ancestors []int) bool {
	if dir == "" {
		return false
	}
	if _, err := os.Lstat(dir); errors.Is(err, os.ErrNotExist) {
		return true // 置き場は matomezu run が作る
	}
	if ownDir(dir) != nil {
		return false
	}
	for _, pid := range ancestors {
		if _, err := os.Lstat(SocketPath(dir, pid)); !errors.Is(err, os.ErrNotExist) {
			return false
		}
	}
	return true
}

// ownDir は、dir が自分の持つフォルダで、ほかの利用者が触れないか（でなければ誤り）
func ownDir(dir string) error {
	st, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	if !st.IsDir() || !onlyMine(dir, st) {
		return fmt.Errorf("%s is not a folder only this user can use", dir)
	}
	return nil
}
