package program

import (
	"bufio"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"github.com/pelletier/go-toml/v2"
)

const PluginID = "matomezu@matomezu"
const ManifestDir = ".codex-plugin"

// PluginRootEnvs は、Codex がプラグインのフックと MCP のプロセスに渡す、プラグインの場所の環境変数（前の物ほど先に見る）。
// 公式に決まった物ではなく、Codex の実行ファイルの中に見える名前（Claude Code のプラグインと同じ名前も渡す）。無ければ部品の版を読まない
var PluginRootEnvs = []string{"PLUGIN_ROOT", "CLAUDE_PLUGIN_ROOT"}

var ListPlugins = []string{"plugin", "list", "--marketplace", "matomezu", "--json"}
var ListMarketplaces = []string{"plugin", "marketplace", "list", "--json"}
var InstallPlugin = []string{"plugin", "add", PluginID}

// CheckRunPlugin は、有効にした登録だけが別の CODEX_HOME に引き継がれ、本体が無いときに起動を止める。
// codex plugin list は通信を待つことがあるので、起動時は設定と同じ家のファイルだけを見る。
func CheckRunPlugin() error {
	home := Home()
	if home == "" {
		return nil
	}
	data, err := os.ReadFile(filepath.Join(home, "config.toml"))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var config struct {
		Marketplaces map[string]struct{} `toml:"marketplaces"`
		Plugins map[string]struct {
			Enabled bool `toml:"enabled"`
		} `toml:"plugins"`
	}
	// 設定の誤りは Codex が知らせる
	if toml.Unmarshal(data, &config) != nil || !config.Plugins[PluginID].Enabled {
		return nil
	}
	root := filepath.Join(home, "plugins", "cache", "matomezu", "matomezu")
	versions, err := os.ReadDir(root)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	install := "matomezu plugin install codex"
	for _, version := range versions {
		if !version.IsDir() && version.Type()&os.ModeSymlink == 0 {
			continue
		}
		ok, err := hasPluginFiles(filepath.Join(root, version.Name()))
		if err != nil || ok {
			return err
		}
		// 版のフォルダだけでも Codex は導入済みと答え、matomezu plugin install は同じ版を入れ直さない
		if _, registered := config.Marketplaces["matomezu"]; registered {
			install = "codex plugin add " + PluginID
		}
	}
	return fmt.Errorf("the matomezu plugin is missing or incomplete in CODEX_HOME \"%s\". Run `%s` with the same CODEX_HOME, then run `matomezu run codex` again", home, install)
}

// hasPluginFiles は、同じ版にマニフェストと MCP の設定がそろっているか
func hasPluginFiles(dir string) (bool, error) {
	for _, name := range []string{filepath.Join(ManifestDir, "plugin.json"), ".mcp.json"} {
		info, err := os.Stat(filepath.Join(dir, name))
		if errors.Is(err, os.ErrNotExist) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		if !info.Mode().IsRegular() {
			return false, nil
		}
	}
	return true, nil
}

// PluginStatus は、現在の場所で見える matomezu の版と有効・無効を CLI の一覧から読む。
func PluginStatus(data []byte) (version string, enabled bool, err error) {
	var list struct {
		Installed []struct {
			ID      string `json:"pluginId"`
			Version string `json:"version"`
			Enabled bool   `json:"enabled"`
		} `json:"installed"`
	}
	if err := json.Unmarshal(data, &list); err != nil {
		return "", false, err
	}
	for _, plugin := range list.Installed {
		if plugin.ID == PluginID {
			return plugin.Version, plugin.Enabled, nil
		}
	}
	return "", false, nil
}

// MarketplacePath は、名前 matomezu が登録済みかと、登録先のフォルダを CLI の一覧から読む。
// 一覧に登録元（marketplaceSource）が無いときは、Codex が読んでいるフォルダ（root）を答える。手元のフォルダでない登録元なら空
func MarketplacePath(data []byte) (path string, found bool, err error) {
	var list struct {
		Marketplaces []struct {
			Name   string `json:"name"`
			Root   string `json:"root"`
			Source *struct {
				Type string `json:"sourceType"`
				Path string `json:"source"`
			} `json:"marketplaceSource"`
		} `json:"marketplaces"`
	}
	if err := json.Unmarshal(data, &list); err != nil {
		return "", false, err
	}
	for _, marketplace := range list.Marketplaces {
		if marketplace.Name == "matomezu" {
			if marketplace.Source == nil {
				return marketplace.Root, true, nil
			}
			if marketplace.Source.Type == "local" {
				return marketplace.Source.Path, true, nil
			}
			return "", true, nil
		}
	}
	return "", false, nil
}

// SetPluginEnabled は、Codex にプラグインの有効・無効を利用者の設定へ書かせる。
func SetPluginEnabled(executable string, enabled bool, diagnostics io.Writer) error {
	return withAppServer(appServer{executable: executable, diagnostics: diagnostics}, func(call appServerCall) error {
		_, err := call("config/value/write", map[string]any{
			"keyPath":       "plugins." + PluginID + ".enabled",
			"value":         enabled,
			"mergeStrategy": "upsert",
		})
		return err
	})
}

// appServerCall は、Codex の app-server に 1 つ頼み、答えの result を返す
type appServerCall func(method string, params any) (json.RawMessage, error)

// appServer は、withAppServer が立てる app-server
type appServer struct {
	executable   string
	diagnostics  io.Writer
	limit        time.Duration // 打ち切るまで（0 は appServerLimit）
	experimental bool          // 試験中の頼み（キューなど）も使うと名乗る
}

// appServerLimit は、立てた app-server を打ち切るまでの、決めないときの長さ
const appServerLimit = 15 * time.Second

// withAppServer は、Codex の app-server を標準入出力で立て、名乗ってから use に頼ませ、終われば止める
func withAppServer(s appServer, use func(appServerCall) error) error {
	ctx, cancel := context.WithTimeout(context.Background(), cmp.Or(s.limit, appServerLimit))
	defer cancel()
	cmd := exec.CommandContext(ctx, s.executable, "app-server", "--listen", "stdio://")
	cmd.Stderr = s.diagnostics
	in, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		in.Close()
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	defer func() {
		in.Close()
		cancel()
		cmd.Wait()
	}()
	write := json.NewEncoder(in)
	read := bufio.NewReader(out)
	id := 0
	call := func(method string, params any) (json.RawMessage, error) {
		id++
		if err := write.Encode(map[string]any{"id": id, "method": method, "params": params}); err != nil {
			return nil, err
		}
		for {
			line, err := read.ReadBytes('\n')
			if err != nil {
				return nil, fmt.Errorf("reading Codex's %s response: %w", method, err)
			}
			var response struct {
				ID     int             `json:"id"`
				Result json.RawMessage `json:"result"`
				Error  *struct {
					Message string `json:"message"`
				} `json:"error"`
			}
			if err := json.Unmarshal(line, &response); err != nil {
				return nil, err
			}
			if response.ID != id {
				continue
			}
			if response.Error != nil {
				return nil, errors.New(response.Error.Message)
			}
			return response.Result, nil
		}
	}
	hello := map[string]any{"clientInfo": map[string]string{"name": "matomezu", "version": "1"}}
	if s.experimental {
		hello["capabilities"] = map[string]any{"experimentalApi": true}
	}
	if _, err := call("initialize", hello); err != nil {
		return err
	}
	if err := write.Encode(map[string]string{"method": "initialized"}); err != nil {
		return err
	}
	return use(call)
}
