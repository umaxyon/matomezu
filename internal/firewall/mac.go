package firewall

// Mac のアプリケーションファイアウォールが matomezu を止めているかを読む（読むだけ。書き換えは OS がコマンドから受け付けない）。
//
// 根拠（macOS 27 で確かめた物）:
//   - ファイアウォールは、実行ファイルを場所でなく署名の識別子で見分け、識別子ごとに 1 行で扱う（ad-hoc 署名でも）。
//     一覧（socketfilterfw --listapps）に出る場所は、その識別子で初めに許可か拒否をした実行ファイルの場所のまま（もう無いこともある）
//   - 止められると、TCP は受けるが、データを流すと切られる。前からある接続とこちらから張った接続は生き、mDNS も止まらない
//   - 読むのは管理者の権限なしでできる。--getappblocked は場所で聞くので、一覧の行の場所と違う版には当てにならない

import (
	"bufio"
	"path/filepath"
	"regexp"
	"strings"
)

// MacState は、Mac のファイアウォールが matomezu を止めている様子（"" は止めていないか、分からない）
type MacState string

const (
	MacBlockAll MacState = "block-all" // 外からの接続をすべてブロックしている
	MacBlocked  MacState = "blocked"   // matomezu の行（同じ識別子の行）が受けを止めている
)

// MacApp は、ファイアウォールの一覧の 1 行
type MacApp struct {
	Path    string
	Blocked bool
}

// MacReading は、socketfilterfw で読んだ物
type MacReading struct {
	Enabled  bool
	BlockAll bool
	Apps     []MacApp
}

var (
	macStateRe = regexp.MustCompile(`\(State = (\d+)\)`)
	macAppRe   = regexp.MustCompile(`^\s*\d+\s*:\s*(.+?)\s*$`)
)

// ParseMacGlobal は、--getglobalstate の出力から、ファイアウォールが入かを読む（State が 1 か 2 なら入。2 は古い OS で、すべてブロックの意味）。
// 読めなければ ok が偽
func ParseMacGlobal(out string) (enabled, blockAll, ok bool) {
	m := macStateRe.FindStringSubmatch(out)
	if m == nil {
		return false, false, false
	}
	return m[1] != "0", m[1] == "2", true
}

// ParseMacBlockAll は、--getblockall の出力から、すべてブロックが入かを読む。読めなければ ok が偽
func ParseMacBlockAll(out string) (on, ok bool) {
	switch {
	case strings.Contains(out, "enabled"):
		return true, true
	case strings.Contains(out, "disabled"):
		return false, true
	}
	return false, false
}

// ParseMacApps は、--listapps の出力から一覧の行を読む（「番号 : 場所」の行と、そのすぐあとの「(Allow …)」「(Block …)」の行）
func ParseMacApps(out string) []MacApp {
	var apps []MacApp
	sc := bufio.NewScanner(strings.NewReader(out))
	for sc.Scan() {
		line := sc.Text()
		if m := macAppRe.FindStringSubmatch(line); m != nil {
			apps = append(apps, MacApp{Path: m[1]})
			continue
		}
		t := strings.TrimSpace(line)
		if len(apps) > 0 && strings.HasPrefix(t, "(Block ") {
			apps[len(apps)-1].Blocked = true
		}
	}
	return apps
}

// DecideMac は、読んだ物から、matomezu を止めているかを決める。isSelf は、一覧の行の場所が matomezu と同じ識別子の物かを答える
func DecideMac(r MacReading, isSelf func(path string) bool) MacState {
	if !r.Enabled {
		return ""
	}
	if r.BlockAll {
		return MacBlockAll
	}
	for _, a := range r.Apps {
		if a.Blocked && isSelf(a.Path) {
			return MacBlocked
		}
	}
	return ""
}

// SameMacApp は、一覧の行の場所が matomezu と同じ識別子の物かを答える。
// その場所の識別子が読めれば自分の識別子（self。読めなければ ""）と比べ、読めなければ（もう無いなど）ファイル名が matomezu かで見る
func SameMacApp(path, self string, identOf func(path string) (string, bool)) bool {
	if id, ok := identOf(path); ok && self != "" {
		return id == self
	}
	return filepath.Base(path) == "matomezu"
}
