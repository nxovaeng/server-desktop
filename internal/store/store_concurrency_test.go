package store_test

import (
	"fmt"
	"path/filepath"
	"sync"
	"testing"

	"xray-panel-desktop/internal/store"
)

// ProfileStore 的读写全程持同一 RWMutex（Save/Delete/SetActive/
// UpdateSSHFingerprint 写锁，List/Get 读锁），并发测试验证：多 goroutine
// 混用读写时不丢 profile、不 corrupt 落盘 JSON、不触发 race。

func TestProfileStoreConcurrentSaveGetList(t *testing.T) {
	ps := store.NewProfileStore(filepath.Join(t.TempDir(), "profiles.json"), store.NewMemoryVault())

	const writers = 8
	const perWriter = 10
	var wg sync.WaitGroup
	errCh := make(chan error, writers*perWriter*3)

	// 写：各写一批互不相同的 direct profile；同时混读 List/Get。
	for w := 0; w < writers; w++ {
		wg.Add(1)
		go func(w int) {
			defer wg.Done()
			for i := 0; i < perWriter; i++ {
				saved, err := ps.Save(store.ServerProfile{
					Name:      fmt.Sprintf("node-%d-%d", w, i),
					Mode:      store.ModeDirect,
					DirectURL: "http://127.0.0.1:8082",
				}, &store.ProfileSecrets{APIToken: "tok"})
				if err != nil {
					errCh <- err
					continue
				}
				if _, _, err := ps.Get(saved.ID); err != nil {
					errCh <- err
				}
				if _, _, err := ps.List(); err != nil {
					errCh <- err
				}
			}
		}(w)
	}
	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Fatalf("concurrent Save/Get/List error: %v", err)
	}

	profiles, _, err := ps.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(profiles) != writers*perWriter {
		t.Fatalf("expected %d profiles, got %d", writers*perWriter, len(profiles))
	}
	seen := make(map[string]bool, len(profiles))
	for _, p := range profiles {
		if seen[p.ID] {
			t.Fatalf("duplicate profile id %q", p.ID)
		}
		seen[p.ID] = true
	}
}

func TestProfileStoreConcurrentSameProfileUpdate(t *testing.T) {
	ps := store.NewProfileStore(filepath.Join(t.TempDir(), "profiles.json"), store.NewMemoryVault())
	saved, err := ps.Save(store.ServerProfile{
		Name: "base", Mode: store.ModeDirect, DirectURL: "http://127.0.0.1:8082",
	}, &store.ProfileSecrets{APIToken: "tok"})
	if err != nil {
		t.Fatal(err)
	}

	// 同一 profile 被 N 个 goroutine 反复改名 + 改指纹：最终必须只有一条记录，
	// 且名字是指定的某一个、文件仍可解析。
	const n = 16
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			name := fmt.Sprintf("renamed-%d", i)
			if _, err := ps.Save(store.ServerProfile{
				ID: saved.ID, Name: name, Mode: store.ModeDirect, DirectURL: "http://127.0.0.1:8082",
			}, &store.ProfileSecrets{}); err != nil {
				t.Error(err)
				return
			}
			if err := ps.UpdateSSHFingerprint(saved.ID, fmt.Sprintf("SHA256:%d", i)); err != nil {
				t.Error(err)
			}
		}(i)
	}
	wg.Wait()

	profiles, _, err := ps.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(profiles) != 1 {
		t.Fatalf("expected exactly 1 profile after concurrent same-id updates, got %d", len(profiles))
	}
	got, _, err := ps.Get(saved.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Name == "" || got.Name == "base" {
		// 名字必须被某一次并发更新改掉（"base" 说明更新全丢了）
		t.Fatalf("expected renamed profile, got name %q", got.Name)
	}
}

func TestProfileStoreConcurrentSetActiveAndDelete(t *testing.T) {
	ps := store.NewProfileStore(filepath.Join(t.TempDir(), "profiles.json"), store.NewMemoryVault())
	ids := make([]string, 0, 10)
	for i := 0; i < 10; i++ {
		saved, err := ps.Save(store.ServerProfile{
			Name: fmt.Sprintf("node-%d", i), Mode: store.ModeDirect, DirectURL: "http://127.0.0.1:8082",
		}, &store.ProfileSecrets{APIToken: "tok"})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, saved.ID)
	}

	var wg sync.WaitGroup
	// 一半 goroutine 反复切 active，另一半删 profile：结束时 List 必须
	// 干净（5 条、无损坏），active 只能是 "" 或某个存活 profile。
	// SetActive 校验 id 是否存在（与写盘持同一把锁），删 active 的
	// Delete 也会清掉/重指它，所以并发下 active 不可能悬空指向已删
	// profile；切到刚被删的 id 只会返回错误，不写盘。
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			for j := 0; j < 20; j++ {
				_ = ps.SetActive(ids[(i+j)%len(ids)])
			}
		}(i)
	}
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_ = ps.Delete(ids[i])
		}(i)
	}
	wg.Wait()

	profiles, activeID, err := ps.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(profiles) != 5 {
		t.Fatalf("expected 5 profiles left, got %d", len(profiles))
	}
	if activeID != "" {
		survivors := make(map[string]bool, len(profiles))
		for _, p := range profiles {
			survivors[p.ID] = true
		}
		if !survivors[activeID] {
			t.Fatalf("active profile %q is not a surviving profile (dangling state)", activeID)
		}
	}

	// 确定性收尾（此时已无并发操作）：把 active 显式切到一个存活
	// profile 再删它，active 必须落到另一个存活 profile 上。
	if len(profiles) > 0 {
		survivor := profiles[0].ID
		if err := ps.SetActive(survivor); err != nil {
			t.Fatal(err)
		}
		if err := ps.Delete(survivor); err != nil {
			t.Fatal(err)
		}
		assertActiveIsSurvivor(t, ps, survivor)
	}
}

// assertActiveIsSurvivor：当前 active 只能是 "" 或某个存活 profile，
// 且绝不能是刚删掉的 id。
func assertActiveIsSurvivor(t *testing.T, ps *store.ProfileStore, deletedID string) {
	t.Helper()
	profiles, activeID, err := ps.List()
	if err != nil {
		t.Fatal(err)
	}
	if activeID == deletedID {
		t.Fatalf("active still points at deleted profile %q", deletedID)
	}
	if activeID == "" {
		return
	}
	for _, p := range profiles {
		if p.ID == activeID {
			return
		}
	}
	t.Fatalf("active %q is not among surviving profiles", activeID)
}

func TestMemoryVaultConcurrentAccess(t *testing.T) {
	vault := store.NewMemoryVault()
	const n = 32
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			account := fmt.Sprintf("p%d:api_token", i%4)
			_ = vault.Set("svc", account, fmt.Sprintf("secret-%d", i))
			_, _ = vault.Get("svc", account)
			if i%8 == 0 {
				_ = vault.Delete("svc", account)
			}
		}(i)
	}
	wg.Wait()
	// 无 panic、无 race 即通过；最终值是某一次写入或已删除，二者都合法。
	for i := 0; i < 4; i++ {
		_, _ = vault.Get("svc", fmt.Sprintf("p%d:api_token", i))
	}
}
