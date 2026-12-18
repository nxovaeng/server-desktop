package main

import "testing"

// GetClientVersion 回显构建时 ldflags 注入的 main.Version；
// 未注入（默认值 dev）与注入为空串时都降级为 dev，不回空。
func TestGetClientVersion(t *testing.T) {
	old := Version
	t.Cleanup(func() { Version = old })

	app := &App{}

	Version = "dev"
	if got := app.GetClientVersion(); got != "dev" {
		t.Fatalf("未注入时应为 dev，得到 %q", got)
	}

	Version = "v0.3.9"
	if got := app.GetClientVersion(); got != "v0.3.9" {
		t.Fatalf("注入 tag 时应原样回显，得到 %q", got)
	}

	Version = "ci-abc1234"
	if got := app.GetClientVersion(); got != "ci-abc1234" {
		t.Fatalf("注入 ci 形态时应原样回显，得到 %q", got)
	}

	Version = ""
	if got := app.GetClientVersion(); got != "dev" {
		t.Fatalf("注入为空串时应降级 dev，得到 %q", got)
	}
}
