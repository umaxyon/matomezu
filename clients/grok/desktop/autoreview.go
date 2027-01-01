package desktop

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
)

// アプリの自動の判定（画面の Auto-Review）。アプリは、画面から送る文に、自動の判定を選んでいる印を添える。印の無いターンでは、
// 許可リストに無いコマンドが確認待ちで止まる。ファイルの形の出どころは、アプリ 3.36.4 の molten の engine.cjs（公式に約束した形ではない）

// TurnDecoration は、会話に送る文に添える、ターンの設定（SendAction の requestContextDecoration）。nil なら添えない。
// daemon は、前のターンの設定に足さず丸ごと置き換え、自分で起こすターンにも使う。だから印だけでなく、アプリが送る利用者の設定も入れる
type TurnDecoration map[string]any

// AutoReviewDecoration は、利用者が自動の判定を選んでいるときの、文に添える設定を返す。home は利用者のホームのフォルダ、appData は %APPDATA%（分からなければ空）。
// 設定を読めないか知らない形のとき、置き換えると消える物（チームの禁止コマンドと、許可のファイルの指示）があるかもしれないときは、nil を返す
func AutoReviewDecoration(home, appData string) TurnDecoration {
	settings := moltenDir(runtime.GOOS, home, appData)
	if settings == "" {
		return nil
	}
	if _, err := os.Stat(filepath.Join(home, ".cursor", "permissions.json")); !errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if !withoutTeam(settings) {
		return nil
	}
	// 項目が無ければアプリの既定（どれも入）
	run := struct {
		Mode      string `json:"mode"`
		WebSearch bool   `json:"webSearchToolEnabled"`
		WebFetch  bool   `json:"webFetchToolEnabled"`
		InCommits bool   `json:"attributeCommitsToAgent"`
		InPRs     bool   `json:"attributePRsToAgent"`
	}{WebSearch: true, WebFetch: true, InCommits: true, InPRs: true}
	if !readSettings(filepath.Join(settings, "run-modes.json"), &run) || run.Mode != "smart_auto" && run.Mode != "smart_auto_with_sandbox" {
		return nil
	}
	attribution := map[bool]string{true: "enabled", false: ""}
	add := TurnDecoration{
		"smartModeClassifierAutoModeEnabled": true,
		"commitAttributionMessage":           attribution[run.InCommits],
		"prAttributionMessage":               attribution[run.InPRs],
		// アプリがいつも添える値
		"readLintsEnabled":           false,
		"searchConversationsEnabled": true,
	}
	if !run.WebSearch {
		add["webSearchEnabled"] = false
	}
	if !run.WebFetch {
		add["webFetchEnabled"] = false
	}
	return add
}

// withoutTeam は、アプリの設定のフォルダ settings のアカウントが、チームに入っていないと分かるか（チームの管理者の設定は、利用者の設定より優先される）
func withoutTeam(settings string) bool {
	var account struct {
		TeamIDs []json.RawMessage `json:"teamIds"`
	}
	return readSettings(filepath.Join(settings, "hosted-account.json"), &account) && account.TeamIDs != nil && len(account.TeamIDs) == 0
}

// moltenDir は、OS system の、アプリの設定のフォルダ（分からなければ空）
func moltenDir(system, home, appData string) string {
	switch {
	case home == "":
		return ""
	case appData != "":
		return filepath.Join(appData, "Cursor", "molten")
	case system == "windows":
		return filepath.Join(home, "AppData", "Roaming", "Cursor", "molten")
	case system == "darwin":
		return filepath.Join(home, "Library", "Application Support", "Cursor", "molten")
	}
	return ""
}

func readSettings(path string, out any) bool {
	raw, err := os.ReadFile(path)
	return err == nil && json.Unmarshal(raw, out) == nil
}
