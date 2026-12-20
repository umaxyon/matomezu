package program

import (
	"encoding/json"
	"slices"
	"testing"
)

// 許可は、足りない物だけを足し、ほかの項目と前からの許可はそのまま残す
func TestAddAllows(t *testing.T) {
	allows := Allows([]string{"view", "perform"})
	if !slices.Equal(allows, []string{"mcp(matomezu_matomezu/view)", "mcp(matomezu_matomezu/perform)"}) {
		t.Fatalf("Allows: %v", allows)
	}
	data := []byte(`{"permissions":{"allow":["mcp(matomezu/join)","mcp(matomezu_matomezu/view)"],"deny":["x"]},"trustedWorkspaces":["/w"]}`)
	missing, err := MissingAllows(data, allows)
	if err != nil || !slices.Equal(missing, []string{"mcp(matomezu_matomezu/perform)"}) {
		t.Fatalf("MissingAllows: %v %v", missing, err)
	}
	out, err := AddAllows(data, missing)
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		Permissions struct {
			Allow []string `json:"allow"`
			Deny  []string `json:"deny"`
		} `json:"permissions"`
		Trusted []string `json:"trustedWorkspaces"`
	}
	if err := json.Unmarshal(out, &got); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(got.Permissions.Allow, []string{"mcp(matomezu/join)", "mcp(matomezu_matomezu/view)", "mcp(matomezu_matomezu/perform)"}) || !slices.Equal(got.Permissions.Deny, []string{"x"}) || !slices.Equal(got.Trusted, []string{"/w"}) {
		t.Fatalf("AddAllows: %s", out)
	}
	if again, _ := MissingAllows(out, allows); len(again) != 0 {
		t.Fatalf("still missing: %v", again)
	}
}

// 設定が無ければ作り、読めない設定は誤りにする（書き換えない）
func TestAllowsSettingsMissingOrBroken(t *testing.T) {
	if missing, err := MissingAllows(nil, Allows([]string{"view"})); err != nil || len(missing) != 1 {
		t.Fatalf("no settings: %v %v", missing, err)
	}
	if _, err := MissingAllows([]byte(`{"permissions":`), Allows([]string{"view"})); err == nil {
		t.Fatal("broken settings read")
	}
}
