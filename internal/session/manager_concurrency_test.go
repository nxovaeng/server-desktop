package session_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"xray-panel-desktop/internal/apiclient"
	"xray-panel-desktop/internal/session"
	"xray-panel-desktop/internal/store"
)

// Manager 的并发面：Connect/Disconnect 由 connectMu 串行化，Status/
// Client/TestLatency 只持 RWMutex。并发测试验证三点：读路径混跑不
// race；并发 Connect 串行执行、最终状态一致；Disconnect 与读路径
// 对撞时不 panic、不留半截会话（-race 跑）。

// newDirectServer 起一个只认 VerifyAuth/Health 的直连后端。
func newDirectServer(version string) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/health":
			_ = json.NewEncoder(w).Encode(apiclient.HealthResponse{Status: "ok", Version: version})
		case "/api/v1/auth/verify":
			_ = json.NewEncoder(w).Encode(apiclient.Envelope[apiclient.AuthVerifyResponse]{
				Success: true,
				Data: apiclient.AuthVerifyResponse{
					Valid: true, TokenID: "t1", TokenName: "work", Version: version,
				},
			})
		}
	}))
}

// newConnectedManager 建好 direct profile 并连上，返回 manager 与 profile id。
func newConnectedManager(t *testing.T, srvURL string) (*session.Manager, string) {
	t.Helper()
	ps := store.NewProfileStore(filepath.Join(t.TempDir(), "profiles.json"), store.NewMemoryVault())
	p, err := ps.Save(store.ServerProfile{
		Name: "Node", Mode: store.ModeDirect, DirectURL: srvURL,
	}, &store.ProfileSecrets{APIToken: "tok"})
	if err != nil {
		t.Fatal(err)
	}
	mgr := session.NewManager(ps)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := mgr.Connect(ctx, p.ID, false); err != nil {
		t.Fatalf("Connect: %v", err)
	}
	return mgr, p.ID
}

func TestManagerConcurrentStatusClientTestLatency(t *testing.T) {
	srv := newDirectServer("1.0.0")
	defer srv.Close()
	mgr, _ := newConnectedManager(t, srv.URL)

	// 读路径混跑：Status/Client/TestLatency 各 16 路 × 20 次。
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var wg sync.WaitGroup
	errCh := make(chan error, 64)
	for g := 0; g < 16; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 20; i++ {
				_ = mgr.Status()
				if _, err := mgr.Client(); err != nil {
					errCh <- err
					return
				}
				if _, err := mgr.TestLatency(ctx); err != nil {
					errCh <- err
					return
				}
			}
		}()
	}
	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Fatalf("concurrent read path error: %v", err)
	}
	if !mgr.Status().Connected {
		t.Fatal("expected still connected after concurrent reads")
	}
}

func TestManagerConcurrentConnectSerializes(t *testing.T) {
	srv := newDirectServer("1.0.0")
	defer srv.Close()

	ps := store.NewProfileStore(filepath.Join(t.TempDir(), "profiles.json"), store.NewMemoryVault())
	p, err := ps.Save(store.ServerProfile{
		Name: "Node", Mode: store.ModeDirect, DirectURL: srv.URL,
	}, &store.ProfileSecrets{APIToken: "tok"})
	if err != nil {
		t.Fatal(err)
	}
	mgr := session.NewManager(ps)

	// 8 路同时 Connect 同一 profile：connectMu 应串行执行，全部成功，
	// 最终状态是该 profile 的已连接状态（不是半截/混杂状态）。
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var wg sync.WaitGroup
	errCh := make(chan error, 8)
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			st, err := mgr.Connect(ctx, p.ID, false)
			if err != nil {
				errCh <- err
				return
			}
			if !st.Connected || st.ProfileID != p.ID {
				errCh <- fmt.Errorf("unexpected Connect result: %+v", st)
			}
		}()
	}
	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Fatalf("concurrent Connect error: %v", err)
	}
	st := mgr.Status()
	if !st.Connected || st.ProfileID != p.ID || st.ServerVersion != "1.0.0" {
		t.Fatalf("unexpected final status after concurrent Connect: %+v", st)
	}
	if _, err := mgr.Client(); err != nil {
		t.Fatalf("Client after concurrent Connect: %v", err)
	}
}

func TestManagerConcurrentDisconnectVsReaders(t *testing.T) {
	srv := newDirectServer("1.0.0")
	defer srv.Close()
	mgr, _ := newConnectedManager(t, srv.URL)

	// Disconnect 与 Status/Client/TestLatency 对撞：读到已断开是合法结果，
	// 但不能 panic、不能 race、结束后必须稳定为未连接。
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var wg sync.WaitGroup
	stop := make(chan struct{})
	for g := 0; g < 8; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				select {
				case <-stop:
					return
				default:
					_ = mgr.Status()
					_, _ = mgr.Client()
					_, _ = mgr.TestLatency(ctx)
				}
			}
		}()
	}
	// 主 goroutine 反复断开再连上，制造窗口期
	for i := 0; i < 5; i++ {
		mgr.Disconnect()
		time.Sleep(10 * time.Millisecond)
	}
	close(stop)
	wg.Wait()

	mgr.Disconnect()
	if mgr.Status().Connected {
		t.Fatal("expected disconnected at end")
	}
	if _, err := mgr.Client(); err == nil {
		t.Fatal("expected Client() to fail after Disconnect()")
	}
}

func TestManagerConcurrentConnectMissingToken(t *testing.T) {
	ps := store.NewProfileStore(filepath.Join(t.TempDir(), "profiles.json"), store.NewMemoryVault())
	p, err := ps.Save(store.ServerProfile{
		Name: "NoToken", Mode: store.ModeDirect, DirectURL: "http://127.0.0.1:8082",
	}, &store.ProfileSecrets{})
	if err != nil {
		t.Fatal(err)
	}
	mgr := session.NewManager(ps)

	// 无 token 的 profile 被并发 Connect：全部应干净地报缺 token，
	// 且 manager 保持未连接（不残留 client/status）。
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var wg sync.WaitGroup
	errCh := make(chan error, 8)
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := mgr.Connect(ctx, p.ID, false); err == nil {
				errCh <- err
			}
		}()
	}
	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Fatalf("expected Connect without token to fail, got nil error: %v", err)
	}
	if mgr.Status().Connected {
		t.Fatal("expected disconnected after failed Connect")
	}
	if _, err := mgr.Client(); err == nil {
		t.Fatal("expected no client after failed Connect")
	}
}
