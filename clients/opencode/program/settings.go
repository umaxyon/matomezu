package program

// opencode の利用者の設定（XDG_CONFIG_HOME か ~/.config の opencode/opencode.json と .jsonc）から、matomezu のプラグインの行を読む

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// listing は、matomezu のプラグインの行がある設定のファイルと、その行のパッケージの書き方（matomezu-opencode か、版の付いた matomezu-opencode@<版>）。
// 開けないファイルと、パッケージの名前が出てくるのに JSON として読めないファイルは、行があるかもしれないので入れ、specs は空
type listing struct {
	file     string
	specs    []string
	unopened bool // 開けなかった
}

func listings() []listing {
	dir := os.Getenv("XDG_CONFIG_HOME")
	if dir == "" {
		h, err := os.UserHomeDir()
		if err != nil {
			return nil
		}
		dir = filepath.Join(h, ".config")
	}
	var found []listing
	for _, name := range []string{"opencode.json", "opencode.jsonc"} {
		file := filepath.Join(dir, "opencode", name)
		b, err := os.ReadFile(file)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			found = append(found, listing{file: file, unopened: true})
			continue
		}
		specs, err := pluginSpecs(b)
		if err == nil && len(specs) > 0 || err != nil && strings.Contains(string(b), Package) {
			found = append(found, listing{file: file, specs: specs})
		}
	}
	return found
}

// Installed は、opencode の利用者の設定に matomezu のプラグインがあるか（開けないファイルは数えない: matomezu update が、入れていない利用者に入れないように）
func Installed() bool {
	return slices.ContainsFunc(listings(), func(l listing) bool { return !l.unopened })
}

// Unopened は、opencode の利用者の設定に、開けないファイルがあるか（matomezu のプラグインが入っているかを確かめられない）
func Unopened() bool {
	return slices.ContainsFunc(listings(), func(l listing) bool { return l.unopened })
}

// Files は、matomezu のプラグインの行がある（か、読めずに確かめられない）、opencode の利用者の設定のファイル
func Files() []string {
	var files []string
	for _, l := range listings() {
		files = append(files, l.file)
	}
	return files
}

// RemoveListed は、opencode から matomezu のプラグインを外すコマンド。opencode は、設定の行と同じ書き方（版も）で名指した物だけを外し、
// 違えば何もせずに成功で終わるので、設定にある書き方ごとに 1 つ。行が無い・読めないなら Remove
func RemoveListed() [][]string {
	var specs []string
	for _, l := range listings() {
		for _, s := range l.specs {
			if !slices.Contains(specs, s) {
				specs = append(specs, s)
			}
		}
	}
	if len(specs) == 0 {
		return Remove
	}
	var commands [][]string
	for _, s := range specs {
		commands = append(commands, []string{"opencode", "plugin", "remove", s})
	}
	return commands
}

// pluginSpecs は、設定 b のプラグインの一覧（plugins と plugin のどちらの鍵も）から、matomezu のパッケージを名指す行の書き方を取り出す
func pluginSpecs(b []byte) ([]string, error) {
	var config struct {
		Plugins []json.RawMessage `json:"plugins"`
		Plugin  []json.RawMessage `json:"plugin"`
	}
	if err := json.Unmarshal(plainJSON(b), &config); err != nil {
		return nil, err
	}
	var specs []string
	for _, row := range slices.Concat(config.Plugins, config.Plugin) {
		if s := rowSpec(row); namesPackage(s) {
			specs = append(specs, s)
		}
	}
	return specs, nil
}

// rowSpec は、プラグインの行（文字列か、{"package": 文字列} か、[文字列, 設定]）のパッケージの書き方（ほかの形なら空）
func rowSpec(row json.RawMessage) string {
	var spec string
	if json.Unmarshal(row, &spec) == nil {
		return spec
	}
	var object struct {
		Package string `json:"package"`
	}
	if json.Unmarshal(row, &object) == nil {
		return object.Package
	}
	var pair []json.RawMessage
	if json.Unmarshal(row, &pair) == nil && len(pair) > 0 && json.Unmarshal(pair[0], &spec) == nil {
		return spec
	}
	return ""
}

// namesPackage は、書き方 spec が matomezu のパッケージを名指すか（似た名前の別のパッケージは違う）
func namesPackage(spec string) bool {
	name, _, _ := strings.Cut(strings.TrimPrefix(spec, "npm:"), "@")
	return name == Package
}

// plainJSON は、コメントと、閉じる括弧の前のコンマのある JSON を、ふつうの JSON にする（文字列の中は変えない）
func plainJSON(b []byte) []byte {
	out := make([]byte, 0, len(b))
	comma := -1 // out の中の、あとに空白しか続いていないコンマの位置（無ければ -1）
	for i := 0; i < len(b); i++ {
		rest := b[i:]
		switch c := b[i]; {
		case c == '"':
			end := i + 1
			for end < len(b) && b[end] != '"' {
				if b[end] == '\\' {
					end++
				}
				end++
			}
			end = min(end+1, len(b))
			out = append(out, b[i:end]...)
			i, comma = end-1, -1
		case bytes.HasPrefix(rest, []byte("//")):
			for i+1 < len(b) && b[i+1] != '\n' {
				i++
			}
		case bytes.HasPrefix(rest, []byte("/*")):
			end := bytes.Index(rest[2:], []byte("*/"))
			if end < 0 {
				return out
			}
			i += end + 3
			out = append(out, ' ')
		default:
			if (c == ']' || c == '}') && comma >= 0 {
				out[comma] = ' '
			}
			if c == ',' {
				comma = len(out)
			} else if !strings.ContainsRune(" \t\r\n", rune(c)) {
				comma = -1
			}
			out = append(out, c)
		}
	}
	return out
}
