package main

// 画面から版を上げる: 常駐が、自分の実行ファイルの matomezu update を切り離して流す。流す中身はここに固定し、画面からは何も受け取らない。
// update が古い常駐を止めても update は止まらず、出力はファイルに残り、できなかった事があれば、終わりに動いている常駐へ伝える

import (
	"encoding/json"
	"errors"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/aiwire"
	"github.com/umaxyon/matomezu/internal/home"
)

// updateLogMax は、画面に見せる出力の長さの上限（バイト。超えたら終わりの方を見せる）
const updateLogMax = 64 << 10

// canRunUpdate は、常駐が版を上げられるか（入れた道具を見分けられるか）
func canRunUpdate() bool {
	_, ok := currentInstaller()
	return ok
}

// runUpdate は、保管庫 h の常駐が版を上げる: 自分の実行ファイルの matomezu update を流し、終わりを待つ
func runUpdate(h *home.Home) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return runLogged(h.UpdateLogPath(), exe, "update", "--from-screen")
}

// runRestore は、画面で利用者が選んだバックアップのファイル path に、保管庫 h の常駐のデータを戻す: 自分の実行ファイルの matomezu restore を切り離して流す
// （restore がこの常駐を止め、戻す前のデータを取ってから差し替え、立て直す）
// 画面から頼まれた事を伝えるため、常駐の合言葉を restoreFromServerEnv に入れて渡す（端末でなくても restore が断らない）
func runRestore(h *home.Home, path string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	s, err := running(h)
	if err != nil {
		return err
	}
	if s == nil {
		return errors.New("the server is not running")
	}
	return runLoggedWith(h.RestoreLogPath(), []string{restoreFromServerEnv + "=" + s.Token}, exe, "restore", path)
}

// tellUpdateEnded は、matomezu update の結果 result（done・failed）を、今動いているこの OS の常駐に伝える。常駐が無いか、もう一方の OS の常駐を使っているか、伝えられなければ何もしない
func tellUpdateEnded(result string) {
	tellHere("api/update/"+result, nil)
}

// tellHooksState は、AI のプログラムが更新したフックを止めているかを、tellUpdateEnded と同じ常駐に伝える
func tellHooksState(s aiwire.HooksState) {
	body, _ := json.Marshal(s)
	tellHere(aiwire.UpdateHooksPath, body)
}

// tellHere は、今動いているこの OS の常駐の口 path に body を送る。常駐が無いか、もう一方の OS の常駐を使っているか、送れなければ何もしない
func tellHere(path string, body []byte) {
	h, err := openHome()
	if err != nil {
		return
	}
	if u, err := h.ReadCounterpart(); err != nil || u != nil {
		return
	}
	if s, err := running(h); err == nil && s != nil {
		if res, err := request(s, http.MethodPost, path, body, 3*time.Second, nil); err == nil {
			res.Body.Close()
		}
	}
}

// updateLog は、保管庫 h の常駐が最後に版を上げたときの出力
func updateLog(h *home.Home) (string, error) {
	return logTail(h.UpdateLogPath(), updateLogMax)
}

// runLogged は、プログラムを切り離して起動し、出力をファイル path に書かせて（前の中身は消す）、終わりを待つ。起動できなければ、その訳を書く
func runLogged(path, name string, args ...string) error {
	return runLoggedWith(path, nil, name, args...)
}

// runLoggedWith は、runLogged に環境変数 env を足して流す
func runLoggedWith(path string, env []string, name string, args ...string) error {
	log, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	defer log.Close()
	cmd := exec.Command(name, args...)
	if len(env) > 0 {
		cmd.Env = append(os.Environ(), env...)
	}
	cmd.Stdout, cmd.Stderr = log, log
	cmd.SysProcAttr = detachedHidden()
	if err := cmd.Start(); err != nil {
		_, _ = log.WriteString(err.Error() + "\n")
		return err
	}
	return cmd.Wait()
}

// logTail は、ファイル path の終わりの max バイトまで（無ければ空）
func logTail(path string, max int) (string, error) {
	b, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if len(b) > max {
		b = b[len(b)-max:]
	}
	return strings.ToValidUTF8(string(b), ""), nil
}
