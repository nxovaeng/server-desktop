package apiclient

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
)

type testPayload struct {
	Name string `json:"name"`
}

// newTestClient returns a Client pointed at the given handler.
func newTestClient(handler http.HandlerFunc) (*Client, *httptest.Server) {
	srv := httptest.NewServer(handler)
	return NewClient(srv.URL, "xrp_test-token", nil), srv
}

func TestDoEnvelopeSuccess(t *testing.T) {
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("Authorization"); got != "Bearer xrp_test-token" {
			t.Errorf("Authorization = %q, want Bearer xrp_test-token", got)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":true,"data":{"name":"ok"}}`))
	})
	defer srv.Close()

	got, err := doEnvelope[testPayload](context.Background(), c, http.MethodGet, "/api/v1/ping", nil)
	if err != nil {
		t.Fatalf("doEnvelope returned error: %v", err)
	}
	if got.Name != "ok" {
		t.Fatalf("data = %+v, want {Name:ok}", got)
	}
}

func TestDoEnvelopeSuccessFalseWithoutErrorIsError(t *testing.T) {
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":false,"error":null,"data":{"name":"ghost"}}`))
	})
	defer srv.Close()

	got, err := doEnvelope[testPayload](context.Background(), c, http.MethodGet, "/api/v1/ping", nil)
	if err == nil {
		t.Fatalf("doEnvelope returned nil error with data %+v: success:false without error must not silently return the zero value", got)
	}
	if got.Name != "" {
		t.Fatalf("data = %+v, want zero value on error", got)
	}
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("error = %T %v, want *APIError", err, err)
	}
	if apiErr.Code != ErrInternal {
		t.Fatalf("code = %q, want %q", apiErr.Code, ErrInternal)
	}
}

func TestDoEnvelopeSuccessFalseWithError(t *testing.T) {
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":false,"error":{"code":"VALIDATION_ERROR","message":"bad input"}}`))
	})
	defer srv.Close()

	_, err := doEnvelope[testPayload](context.Background(), c, http.MethodGet, "/api/v1/ping", nil)
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("error = %T %v, want *APIError", err, err)
	}
	if apiErr.Code != ErrValidation || apiErr.Message != "bad input" {
		t.Fatalf("apiErr = %+v, want code VALIDATION_ERROR message 'bad input'", apiErr)
	}
}

func TestDoEnvelopeUnauthorizedMaps401(t *testing.T) {
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"success":false,"error":{"code":"UNAUTHORIZED","message":"token expired"}}`))
	})
	defer srv.Close()

	_, err := doEnvelope[testPayload](context.Background(), c, http.MethodGet, "/api/v1/ping", nil)
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("error = %T %v, want *APIError", err, err)
	}
	if apiErr.HTTPStatus != http.StatusUnauthorized {
		t.Fatalf("HTTPStatus = %d, want 401", apiErr.HTTPStatus)
	}
	if apiErr.Code != ErrUnauthorized || apiErr.Message != "token expired" {
		t.Fatalf("apiErr = %+v, want code UNAUTHORIZED message 'token expired'", apiErr)
	}
}

func TestLastErrorTracksMostRecentCall(t *testing.T) {
	calls := 0
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		calls++
		w.Header().Set("Content-Type", "application/json")
		if calls == 1 {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"success":false,"error":{"code":"UNAUTHORIZED","message":"token expired"}}`))
			return
		}
		_, _ = w.Write([]byte(`{"success":true,"data":{"name":"ok"}}`))
	})
	defer srv.Close()

	if got := c.LastError(); got != nil {
		t.Fatalf("LastError before any call = %+v, want nil", got)
	}
	if _, err := doEnvelope[testPayload](context.Background(), c, http.MethodGet, "/api/v1/ping", nil); err == nil {
		t.Fatal("first call must fail with 401")
	}
	last := c.LastError()
	if last == nil || last.Code != ErrUnauthorized || last.HTTPStatus != http.StatusUnauthorized {
		t.Fatalf("LastError after 401 = %+v, want UNAUTHORIZED/401", last)
	}
	// A later successful call clears the record: a stale 401 must never be
	// reported for a different failure afterwards.
	if _, err := doEnvelope[testPayload](context.Background(), c, http.MethodGet, "/api/v1/ping", nil); err != nil {
		t.Fatalf("second call: %v", err)
	}
	if got := c.LastError(); got != nil {
		t.Fatalf("LastError after success = %+v, want nil", got)
	}
}

func TestLastErrorNonAPIErrorClearsRecord(t *testing.T) {
	calls := 0
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		calls++
		w.Header().Set("Content-Type", "application/json")
		if calls == 1 {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"success":false,"error":{"code":"UNAUTHORIZED","message":"token expired"}}`))
			return
		}
		// Second call fails with a plain body: still an APIError, but with
		// no code; the previous UNAUTHORIZED record must be replaced.
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`upstream exploded`))
	})
	defer srv.Close()

	if _, err := doEnvelope[testPayload](context.Background(), c, http.MethodGet, "/api/v1/ping", nil); err == nil {
		t.Fatal("first call must fail with 401")
	}
	if _, err := doEnvelope[testPayload](context.Background(), c, http.MethodGet, "/api/v1/ping", nil); err == nil {
		t.Fatal("second call must fail with 500")
	}
	last := c.LastError()
	if last == nil || last.Code != "" || last.HTTPStatus != http.StatusInternalServerError {
		t.Fatalf("LastError after 500 = %+v, want empty code/500", last)
	}
}

func TestDoEnvelopeNon200PlainBodyAsMessage(t *testing.T) {
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`upstream exploded`))
	})
	defer srv.Close()

	_, err := doEnvelope[testPayload](context.Background(), c, http.MethodGet, "/api/v1/ping", nil)
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("error = %T %v, want *APIError", err, err)
	}
	if apiErr.HTTPStatus != http.StatusInternalServerError {
		t.Fatalf("HTTPStatus = %d, want 500", apiErr.HTTPStatus)
	}
	if apiErr.Message != "upstream exploded" {
		t.Fatalf("message = %q, want raw body as message", apiErr.Message)
	}
}

func TestDoEnvelopeNon200EnvelopeErrorWinsOverBody(t *testing.T) {
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"success":false,"error":{"code":"NOT_FOUND","message":"no such user"}}`))
	})
	defer srv.Close()

	_, err := doEnvelope[testPayload](context.Background(), c, http.MethodGet, "/api/v1/ping", nil)
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("error = %T %v, want *APIError", err, err)
	}
	if apiErr.HTTPStatus != http.StatusNotFound || apiErr.Code != ErrNotFound {
		t.Fatalf("apiErr = %+v, want 404 NOT_FOUND", apiErr)
	}
}

func TestDoEnvelopeUnparseableEnvelopeIsError(t *testing.T) {
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{this is not json`))
	})
	defer srv.Close()

	_, err := doEnvelope[testPayload](context.Background(), c, http.MethodGet, "/api/v1/ping", nil)
	if err == nil {
		t.Fatal("doEnvelope returned nil error for unparseable envelope")
	}
}

func TestHealthNon200MapsStatus(t *testing.T) {
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`not ready`))
	})
	defer srv.Close()

	_, err := c.Health(context.Background())
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("error = %T %v, want *APIError", err, err)
	}
	if apiErr.HTTPStatus != http.StatusServiceUnavailable {
		t.Fatalf("HTTPStatus = %d, want 503", apiErr.HTTPStatus)
	}
}

func TestStreamLogsReceivesEventsAndIgnoresHeartbeats(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var mu sync.Mutex
	var received []LogsResponse
	var handlerErr string
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		if got := r.URL.Query().Get("service"); got != "xray" {
			mu.Lock()
			handlerErr = fmt.Sprintf("service = %q, want xray", got)
			mu.Unlock()
		}
		if got := r.URL.Query().Get("lines"); got != "100" {
			mu.Lock()
			handlerErr = fmt.Sprintf("lines = %q, want 100", got)
			mu.Unlock()
		}
		if got := r.Header.Get("Authorization"); got != "Bearer xrp_test-token" {
			mu.Lock()
			handlerErr = fmt.Sprintf("Authorization = %q, want Bearer xrp_test-token", got)
			mu.Unlock()
		}
		if got := r.Header.Get("Accept"); got != "text/event-stream" {
			mu.Lock()
			handlerErr = fmt.Sprintf("Accept = %q, want text/event-stream", got)
			mu.Unlock()
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flusher, ok := w.(http.Flusher)
		if !ok {
			mu.Lock()
			handlerErr = "ResponseWriter does not implement Flusher"
			mu.Unlock()
			return
		}
		fmt.Fprint(w, "event: log\ndata: {\"service\":\"xray\",\"lines\":100,\"content\":\"line1\\nline2\"}\n\n")
		flusher.Flush()
		fmt.Fprint(w, ": heartbeat\n\n")
		flusher.Flush()
		fmt.Fprint(w, "event: log\ndata: {\"service\":\"xray\",\"lines\":100,\"content\":\"line1\\nline2\\nline3\"}\n\n")
		flusher.Flush()
		<-r.Context().Done()
	})
	defer srv.Close()

	err := c.StreamLogs(ctx, "xray", 100, func(ev LogsResponse) {
		mu.Lock()
		received = append(received, ev)
		n := len(received)
		mu.Unlock()
		if n == 2 {
			cancel()
		}
	})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("StreamLogs error = %v, want context.Canceled", err)
	}
	mu.Lock()
	defer mu.Unlock()
	if handlerErr != "" {
		t.Fatal(handlerErr)
	}
	if len(received) != 2 {
		t.Fatalf("received %d events, want 2 (heartbeat must not dispatch)", len(received))
	}
	if received[0].Content != "line1\nline2" {
		t.Fatalf("event 0 content = %q, want %q", received[0].Content, "line1\nline2")
	}
	if received[1].Content != "line1\nline2\nline3" {
		t.Fatalf("event 1 content = %q, want %q", received[1].Content, "line1\nline2\nline3")
	}
}

func TestStreamLogsNon200ReturnsAPIError(t *testing.T) {
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"success":false,"error":{"code":"UNAUTHORIZED","message":"token expired"}}`))
	})
	defer srv.Close()

	called := false
	err := c.StreamLogs(context.Background(), "xray", 100, func(LogsResponse) { called = true })
	if called {
		t.Fatal("onEvent must not be called on a non-2xx response")
	}
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("error = %T %v, want *APIError", err, err)
	}
	if apiErr.Code != ErrUnauthorized || apiErr.HTTPStatus != http.StatusUnauthorized {
		t.Fatalf("apiErr = %+v, want code UNAUTHORIZED status 401", apiErr)
	}
}

func TestStreamIncludeEndpoints(t *testing.T) {
	var got []string
	c, srv := newTestClient(func(w http.ResponseWriter, r *http.Request) {
		got = append(got, r.Method+" "+r.URL.Path)
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/v1/nginx/stream-include":
			_, _ = w.Write([]byte(`{"success":true,"data":{"status":"missing","main_config":"/etc/nginx/nginx.conf","stream_dir":"/etc/nginx/stream.d","managed":false,"conflicts":[],"warnings":["w1"],"message":"not included"}}`))
		case "/api/v1/nginx/stream-include/preview":
			_, _ = w.Write([]byte(`{"success":true,"data":{"status":"missing","main_config":"/etc/nginx/nginx.conf","diff":"+stream {}","snippet":"stream {}","insert_position":42,"conflicts":[],"warnings":[],"message":""}}`))
		case "/api/v1/nginx/stream-include/apply":
			_, _ = w.Write([]byte(`{"success":true,"data":{"status":"ready","applied":true,"main_config":"/etc/nginx/nginx.conf","backup_path":"/etc/nginx/nginx.conf.bak.20261213-233000","reloaded":true,"warnings":[],"message":"done"}}`))
		default:
			t.Errorf("unexpected path %s", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	})
	defer srv.Close()

	st, err := c.GetStreamIncludeStatus(context.Background())
	if err != nil {
		t.Fatalf("GetStreamIncludeStatus: %v", err)
	}
	if st.Status != "missing" || st.StreamDir != "/etc/nginx/stream.d" || len(st.Warnings) != 1 {
		t.Fatalf("status = %+v, want missing with stream_dir and one warning", st)
	}
	pv, err := c.PreviewStreamIncludeFix(context.Background())
	if err != nil {
		t.Fatalf("PreviewStreamIncludeFix: %v", err)
	}
	if pv.Diff != "+stream {}" || pv.InsertPosition != float64(42) {
		t.Fatalf("preview = %+v, want diff and numeric insert_position preserved", pv)
	}
	res, err := c.ApplyStreamIncludeFix(context.Background())
	if err != nil {
		t.Fatalf("ApplyStreamIncludeFix: %v", err)
	}
	if !res.Applied || !res.Reloaded || res.BackupPath != "/etc/nginx/nginx.conf.bak.20261213-233000" {
		t.Fatalf("apply = %+v, want applied+reloaded with backup_path", res)
	}
	want := []string{
		"GET /api/v1/nginx/stream-include",
		"GET /api/v1/nginx/stream-include/preview",
		"POST /api/v1/nginx/stream-include/apply",
	}
	if len(got) != len(want) {
		t.Fatalf("requests = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("requests = %v, want %v", got, want)
		}
	}
}

func TestStreamLogsNilHandlerIsError(t *testing.T) {
	c := NewClient("http://127.0.0.1:1", "tok", nil)
	if err := c.StreamLogs(context.Background(), "xray", 100, nil); err == nil {
		t.Fatal("StreamLogs with nil onEvent returned nil error")
	}
}
