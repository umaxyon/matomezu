package main

// 画面が使えなくなっても追加プラグインを直せるコマンド（matomezu list-plugins・disable-plugin <id>・reset-ui-mapping）: 常駐に頼む。
// 有効にするのは画面だけ（有効にする前の確かめを飛ばさないため）

import (
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"text/tabwriter"
)

type listPluginsCmd struct{}

type disablePluginCmd struct {
	ID string `arg:"" help:"The id of the installed plugin (such as @you/hello)."`
}

type resetUiMappingCmd struct{}

// pluginState は、常駐が答える追加プラグイン 1 つの様子（internal/server の PluginState）
type pluginState struct {
	ID      string `json:"id"`
	Version string `json:"version"`
	State   string `json:"state"`
	Warned  bool   `json:"warned"`
	Unmet   []struct {
		Kind       string `json:"kind"`
		Dependency string `json:"dependency"`
		Range      string `json:"range"`
		Version    string `json:"version"`
	} `json:"unmet"`
	Reason string `json:"reason"`
}

// Run は、入れた追加プラグインを 1 行ずつ「id 版 様子」で出す
func (c *listPluginsCmd) Run() error {
	s, err := pluginServer()
	if err != nil {
		return err
	}
	var got struct {
		Plugins []pluginState `json:"plugins"`
	}
	if err := askServer(s, http.MethodGet, "api/plugins", nil, &got); err != nil {
		return err
	}
	writePluginStates(os.Stdout, got.Plugins)
	return nil
}

// writePluginStates は、追加プラグインの様子を列をそろえて書く
func writePluginStates(w io.Writer, plugins []pluginState) {
	if len(plugins) == 0 {
		fmt.Fprintln(w, "No plugins are installed.")
		return
	}
	tw := tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
	for _, p := range plugins {
		version := p.Version
		if version == "" {
			version = "-"
		}
		fmt.Fprintf(tw, "%s\t%s\t%s\n", p.ID, version, stateText(p))
	}
	tw.Flush()
}

// stateText は、追加プラグインの様子の短い英語
func stateText(p pluginState) string {
	switch p.State {
	case "on":
		if p.Warned {
			return "on, but some of its definitions do not work"
		}
		return "on"
	case "unmet":
		needs := make([]string, 0, len(p.Unmet))
		for _, u := range p.Unmet {
			switch u.Kind {
			case "cycle":
				return "off: its dependencies form a cycle"
			case "version":
				needs = append(needs, fmt.Sprintf("%s %s (it has %s)", u.Dependency, u.Range, u.Version))
			case "off":
				needs = append(needs, u.Dependency+" turned on")
			default:
				needs = append(needs, u.Dependency)
			}
		}
		return "off: needs " + strings.Join(needs, ", ")
	case "failed":
		return fmt.Sprintf("off: could not be built (%s)", p.Reason)
	case "dropped":
		return "not read: uninstall it"
	default:
		return "off"
	}
}

// Run は、入れた追加プラグインを常駐に無効に戻させる
func (c *disablePluginCmd) Run() error {
	s, err := pluginServer()
	if err != nil {
		return err
	}
	var got struct {
		Changed bool `json:"changed"`
	}
	if err := askServer(s, http.MethodPost, "api/plugins/disable", map[string]any{"id": c.ID}, &got); err != nil {
		return err
	}
	if got.Changed {
		fmt.Printf("Turned the plugin %s off. Turn it on again in Settings > Plugins on the screen.\n", c.ID)
	} else {
		fmt.Printf("%s is already off.\n", c.ID)
	}
	return nil
}

// Run は、利用者の設定の UI マッピングの差分を常駐に消させる
func (c *resetUiMappingCmd) Run() error {
	s, err := pluginServer()
	if err != nil {
		return err
	}
	var got struct {
		Changed bool `json:"changed"`
	}
	if err := askServer(s, http.MethodPost, "api/settings/reset-ui-mapping", nil, &got); err != nil {
		return err
	}
	if got.Changed {
		fmt.Println("Put the screen's parts back to the default arrangement.")
	} else {
		fmt.Println("The screen's parts are already in the default arrangement.")
	}
	return nil
}
