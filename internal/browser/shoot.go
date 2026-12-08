package browser

// 見えない形で起こした Chrome・Edge に URL を描かせて撮る（AI に頼まれてページを描くため）。
// 撮るたびに起こして止める（WSL からは Windows のブラウザのデバッグの口に届かないため、--screenshot で 1 枚撮る形にする）。
// 利用者がふだん使うブラウザのプロフィールとは別の、使い捨てのフォルダで起こす

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// ErrNoHeadless は、見えない形で起こせる Chrome・Edge が見つからない
var ErrNoHeadless = errors.New("no Chrome or Edge found")

// Shoot は、見えない形で起こしたブラウザに url を width×height の窓で描かせ、撮った PNG を返す。
// ブラウザは、描いたページが読み込みを終えたときに撮って止まる（描き終えるまで読み込みを終えさせないのは、url を配る側）
func Shoot(ctx context.Context, url string, width, height int) ([]byte, error) {
	exe, err := headlessBrowser()
	if err != nil {
		return nil, err
	}
	dir, err := shotDir()
	if err != nil {
		return nil, err
	}
	defer removeDir(dir)
	profile, shot := filepath.Join(dir, "profile"), filepath.Join(dir, "shot.png")
	args := []string{
		"--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
		"--disable-extensions", "--mute-audio", "--force-device-scale-factor=1",
		"--user-data-dir=" + hostPath(profile), "--screenshot=" + hostPath(shot),
		"--window-size=" + strconv.Itoa(width) + "," + strconv.Itoa(height),
	}
	// 待つ期限の少し前に、ブラウザが自分で読み込みを止めて撮り、終わる（WSL から起こした Windows のブラウザは、こちらで止めても止まらない）
	if deadline, ok := ctx.Deadline(); ok {
		if wait := time.Until(deadline) - stopMargin; wait > 0 {
			args = append(args, "--timeout="+strconv.FormatInt(wait.Milliseconds(), 10))
		}
	}
	args = append(args, url)
	out, err := exec.CommandContext(ctx, exe, args...).CombinedOutput()
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	png, readErr := os.ReadFile(shot)
	if readErr != nil {
		if err != nil {
			return nil, fmt.Errorf("the browser stopped without a picture: %v: %s", err, lastLine(out))
		}
		return nil, fmt.Errorf("the browser wrote no picture: %s", lastLine(out))
	}
	return png, nil
}

// stopMargin は、待つ期限より前にブラウザが自分で止まる余裕
const stopMargin = 3 * time.Second

// removeDir は、撮るのに使ったフォルダを消す。止めたブラウザがまだファイルを放していなければ、しばらく後で消し直す（一時のフォルダに溜めない）
func removeDir(dir string) {
	if os.RemoveAll(dir) == nil {
		return
	}
	go func() {
		for range 20 {
			time.Sleep(time.Second)
			if os.RemoveAll(dir) == nil {
				return
			}
		}
	}()
}

func lastLine(out []byte) string {
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	return strings.TrimSpace(lines[len(lines)-1])
}

// headlessBrowser は、見えない形で起こせるブラウザの実行ファイル（WSL では Windows の側の物）
func headlessBrowser() (string, error) {
	for _, p := range headlessCandidates() {
		if p == "" {
			continue
		}
		if filepath.IsAbs(p) {
			if st, err := os.Stat(p); err == nil && !st.IsDir() {
				return p, nil
			}
			continue
		}
		if found, err := exec.LookPath(p); err == nil {
			return found, nil
		}
	}
	return "", ErrNoHeadless
}

func headlessCandidates() []string {
	switch {
	case runtime.GOOS == "windows":
		return windowsBrowsers(os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LOCALAPPDATA"))
	case OnWSL():
		env := windowsEnv("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")
		return windowsBrowsers(env[0], env[1], env[2])
	case runtime.GOOS == "darwin":
		home, _ := os.UserHomeDir()
		var cs []string
		for _, root := range []string{"/Applications", filepath.Join(home, "Applications")} {
			cs = append(cs,
				root+"/Google Chrome.app/Contents/MacOS/Google Chrome",
				root+"/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
				root+"/Chromium.app/Contents/MacOS/Chromium")
		}
		return cs
	}
	return []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable"}
}

// windowsBrowsers は、Windows の Edge・Chrome の置き場（Windows のフォルダの名前。WSL では Linux から見た名前に直す）
func windowsBrowsers(programFilesX86, programFiles, localAppData string) []string {
	var cs []string
	add := func(root, rest string) {
		if root == "" {
			return
		}
		p := root + `\` + rest
		if OnWSL() {
			p = linuxPath(p)
		}
		cs = append(cs, p)
	}
	for _, root := range []string{programFilesX86, programFiles, localAppData} {
		add(root, `Microsoft\Edge\Application\msedge.exe`)
	}
	for _, root := range []string{programFiles, programFilesX86, localAppData} {
		add(root, `Google\Chrome\Application\chrome.exe`)
	}
	return cs
}

// shotDir は、撮るたびの使い捨てのフォルダ（WSL では、Windows のブラウザが書けるよう Windows の一時フォルダの下）
func shotDir() (string, error) {
	root := ""
	if OnWSL() {
		temp := windowsEnv("TEMP")[0]
		if temp == "" {
			return "", errors.New("cannot find the Windows temporary folder")
		}
		root = linuxPath(temp)
	}
	return os.MkdirTemp(root, "matomezu-shot-")
}

// windowsEnv は、WSL から Windows の環境変数を読む（読めなければ空）
func windowsEnv(names ...string) []string {
	out := make([]string, len(names))
	refs := make([]string, len(names))
	for i, n := range names {
		refs[i] = "%" + n + "%"
	}
	b, err := exec.Command("cmd.exe", "/d", "/c", "echo "+strings.Join(refs, "*")).Output()
	if err != nil {
		return out
	}
	// cmd.exe が前に混ぜる行（今のフォルダが UNC だという知らせなど）を除き、最後の行を読む（区切りの * はフォルダの名前に使えない）
	got := strings.Split(lastLine(b), "*")
	for i := range names {
		if i < len(got) && got[i] != refs[i] {
			out[i] = strings.TrimSpace(got[i])
		}
	}
	return out
}

// linuxPath は、Windows のフォルダの名前を WSL から見た名前に直す（直せなければ空）
func linuxPath(win string) string {
	b, err := exec.Command("wslpath", "-u", win).Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}

// hostPath は、ブラウザに渡すフォルダの名前（WSL では Windows の名前に直す）
func hostPath(p string) string {
	if !OnWSL() {
		return p
	}
	b, err := exec.Command("wslpath", "-w", p).Output()
	if err != nil {
		return p
	}
	return strings.TrimSpace(string(b))
}
