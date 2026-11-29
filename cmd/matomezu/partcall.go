package main

// AI ごとの部品が呼ぶコマンド（cli の `part:""` の付いた組の下。matomezu <AI の名前> ...）: 部品と本体は別々に配られ、
// 部品の行を動かす PATH の matomezu が、部品より古いことがある（PATH に別の古い matomezu がある・開発で本体を作り直す前）。
// その本体が知らない引数（--name と --name=value）は読み飛ばして動く。部品は、古い本体に読み飛ばされても困らない引数だけを足し、値は --name=value で書く
// （空白で区切った値は、知らない引数の値か位置引数か見分けられない）。人が打つコマンドは、知らない引数を今までどおり断る。
// それでも読めない行（知らないサブコマンドなど）は、原因の部品と直し方を AI に渡す（server.PartMismatch）:
// フック（`hook:""` の付いた組の下）は、話しかけと会話の始まりのイベントでだけ AI に足す文として出し、何があっても 0 で終える。フックでない物（MCP など）は標準エラーに出して 1 で終える

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/alecthomas/kong"
	claudelaunch "github.com/umaxyon/matomezu/clients/claude-code/launch"
	codexlaunch "github.com/umaxyon/matomezu/clients/codex/launch"
	opencodelaunch "github.com/umaxyon/matomezu/clients/opencode/launch"
	"github.com/umaxyon/matomezu/internal/server"
)

// partCall は、AI ごとの部品が呼んだコマンドの様子（部品が呼んだのでなければ program が空）。コマンドの Run が受け取る（kong.Bind）
type partCall struct {
	program string   // 部品の組の名前（claude-code など）
	hook    bool     // フックの行
	skipped []string // 読み飛ばした引数の名前
}

// partPrograms は、部品の組の名前 → 部品を入れた AI のプログラムの名前と、部品を外すコマンド
var partPrograms = map[string]struct {
	title  string
	remove []string
}{
	"claude-code": {"Claude Code", claudelaunch.Remove[0]},
	"codex":       {"Codex", codexlaunch.Remove[0]},
	"opencode":    {"opencode", opencodelaunch.Remove[0]},
}

// partArgs は、コマンドの引数 args が部品の呼ぶコマンドなら、その組の下で誰も知らない引数を除いた物と、その様子を返す（ほかはそのまま）。
// 知っている引数の値を空白で区切って書いた物は、次の語を値として残す。`--` の後ろは触らない
func partArgs(app *kong.Application, args []string) ([]string, partCall) {
	if len(args) == 0 {
		return args, partCall{}
	}
	group := childNamed(app.Node, args[0])
	if group == nil || !group.Tag.Has("part") {
		return args, partCall{}
	}
	call := partCall{program: group.Name}
	if len(args) > 1 {
		if sub := childNamed(group, args[1]); sub != nil && sub.Tag.Has("hook") {
			call.hook = true
		}
	}
	known := map[string]*kong.Flag{}
	for _, f := range app.Flags {
		known[f.Name] = f
	}
	collectFlags(group, known)
	kept := make([]string, 0, len(args))
	for i := 0; i < len(args); i++ {
		a := args[i]
		if a == "--" {
			kept = append(kept, args[i:]...)
			break
		}
		name, valued := strings.CutPrefix(a, "--")
		if !valued || name == "" {
			kept = append(kept, a)
			continue
		}
		name, _, hasValue := strings.Cut(name, "=")
		f, ok := known[name]
		if !ok {
			call.skipped = append(call.skipped, "--"+name)
			continue
		}
		kept = append(kept, a)
		if !hasValue && !f.IsBool() && !f.IsCounter() && i+1 < len(args) {
			i++
			kept = append(kept, args[i])
		}
	}
	return kept, call
}

// childNamed は、node の下のコマンドのうち、名前か別名が name の物（無ければ nil）
func childNamed(node *kong.Node, name string) *kong.Node {
	for _, c := range node.Children {
		if c.Name == name {
			return c
		}
		for _, a := range c.Aliases {
			if a == name {
				return c
			}
		}
	}
	return nil
}

// collectFlags は、node とその下の全部のコマンドの引数を、名前（別名も）で known に足す
func collectFlags(node *kong.Node, known map[string]*kong.Flag) {
	for _, f := range node.Flags {
		known[f.Name] = f
		for _, a := range f.Aliases {
			known[a] = f
		}
	}
	for _, c := range node.Children {
		collectFlags(c, known)
	}
}

// mismatch は、部品が、それを動かすこの matomezu より新しい事の中身（failed は動かせなかった部品の行。読み飛ばして動いたなら空）
func (c partCall) mismatch(failed string) server.PartMismatch {
	p := partPrograms[c.program]
	m := server.PartMismatch{
		Program: p.title, PartVersion: partVersion(c.program), Exe: selfExecutable(), Version: version,
		Dev: version == devVersion, Remove: strings.Join(p.remove, " "), Failed: failed,
	}
	if m.Program == "" {
		m.Program = c.program
	}
	return m
}

// newerPart は、部品がこの matomezu より新しいと分かるなら、その中身を返す（分からない・新しくないなら nil）。
// 知らない引数を読み飛ばしたか、部品の版がこの matomezu の版より新しい（どちらもリリースの版のときだけ比べる）
func (c partCall) newerPart() *server.PartMismatch {
	if c.program == "" {
		return nil
	}
	m := c.mismatch("")
	if len(c.skipped) == 0 && (m.Dev || m.PartVersion == "" || !versionLess(version, m.PartVersion)) {
		return nil
	}
	return &m
}

// partVersion は、AI のプログラムが部品の行に渡した部品の場所から読んだ、部品の版（その AI の事情で読めなければ空）
func partVersion(program string) string {
	var envs []string
	manifest := ""
	switch program {
	case "claude-code":
		envs, manifest = []string{claudelaunch.PluginRootEnv}, claudelaunch.ManifestDir
	case "codex":
		envs, manifest = codexlaunch.PluginRootEnvs, codexlaunch.ManifestDir
	}
	for _, env := range envs {
		if root := os.Getenv(env); root != "" {
			if v, err := pluginVersion(filepath.Join(root, manifest, "plugin.json")); err == nil {
				return v
			}
		}
	}
	return ""
}

// partFailed は、部品が呼んだ行 args を読めなかったときに、原因の部品と直し方を出し、終える値を返す（err は読めなかった訳。hook はフックの入力を読む）
func partFailed(c partCall, args []string, err error, hook func() hookInput, out, errOut io.Writer) int {
	text := c.mismatch("matomezu " + strings.Join(args, " ")).Text()
	if !c.hook {
		fmt.Fprintf(errOut, "error: %v\n%s\n", err, text)
		return 1
	}
	in := hook()
	switch in.eventName() {
	case "UserPromptSubmit", "SessionStart":
		answer := map[string]any{"hookSpecificOutput": map[string]any{"hookEventName": in.eventName(), "additionalContext": text}}
		_ = json.NewEncoder(out).Encode(answer)
	}
	return 0
}
