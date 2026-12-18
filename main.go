package main

import (
	"embed"
	"log"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

//go:embed all:frontend/dist
var assets embed.FS

// Version 是桌面客户端版本号，构建时由 ldflags 注入：
// -X main.Version=<tag 名 | ci-<sha>>（见 scripts/build.sh 与
// .github/workflows）。未注入的本地开发构建显示 dev。
var Version = "dev"

func main() {
	app := NewApp()

	err := wails.Run(&options.App{
		Title:     "Xray Panel Desktop",
		Width:     1280,
		Height:    820,
		MinWidth:  1024,
		MinHeight: 680,
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		OnStartup:  app.startup,
		OnShutdown: app.shutdown,
		Bind: []interface{}{
			app,
		},
	})
	if err != nil {
		log.Fatalf("failed to run application: %v", err)
	}
}
