package plugin

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/Masterminds/semver/v3"
)

func TestAPIVersionIsSemver(t *testing.T) {
	if _, err := semver.StrictNewVersion(APIVersion); err != nil {
		t.Fatalf("api-version.txt is not a semver version: %q", APIVersion)
	}
}

// 同梱プラグインとテストの追加プラグインは、今のホストのプラグイン API の版で読める。
// プラグイン API の版の minor（0.x の間）や major を上げた回に落ちて、pluginApi を直して作り直す物を教える
func TestRepoPluginsFitAPIVersion(t *testing.T) {
	var found []string
	for _, pattern := range []string{"../../bundled-plugins/*/" + ManifestFile, "../../test/added-plugins/*/" + ManifestFile} {
		files, err := filepath.Glob(pattern)
		if err != nil {
			t.Fatal(err)
		}
		found = append(found, files...)
	}
	if len(found) == 0 {
		t.Fatal("no plugins found")
	}
	for _, f := range found {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		var m struct {
			PluginAPI string `json:"pluginApi"`
		}
		if err := json.Unmarshal(b, &m); err != nil {
			t.Fatalf("%s: %v", f, err)
		}
		if err := APIFits(m.PluginAPI, APIVersion); err != nil {
			t.Errorf("%s: %v", filepath.Dir(f), err)
		}
	}
}
