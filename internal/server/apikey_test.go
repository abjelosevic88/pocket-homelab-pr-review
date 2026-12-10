package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	core "github.com/abjelosevic88/pocket-homelab-core/sdk"
	"github.com/abjelosevic88/pocket-homelab-pr-review/internal/store"
)

const fakeSetupURL = "https://ai.example.com/settings/app-defaults#api-key"

// fakePocketAI is Core (links) and Pocket AI (inference) in one: background
// requests are refused with api_key_required until the person has a key.
type fakePocketAI struct {
	*httptest.Server
	mu         sync.Mutex
	hasKey     bool // what a refusal depends on
	modelsSay  *bool
	background int // background requests answered or refused
	person     int // person-triggered requests answered
	refused    int
}

func newFakePocketAI(t *testing.T) *fakePocketAI {
	f := &fakePocketAI{}
	mux := http.NewServeMux()
	js := func(w http.ResponseWriter, code int, v any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(code)
		_ = json.NewEncoder(w).Encode(v)
	}
	mux.HandleFunc("GET /api/v1/links/status", func(w http.ResponseWriter, r *http.Request) {
		js(w, 200, []core.LinkState{{App: "ai", Scope: core.InferenceScope, State: "on", On: true}})
	})
	mux.HandleFunc("POST /api/v1/links/token", func(w http.ResponseWriter, r *http.Request) {
		js(w, 200, core.LinkToken{AccessToken: "link", ExpiresIn: 60, App: "ai", URL: f.URL})
	})
	mux.HandleFunc("GET /api/v1/inference/models", func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		has := f.hasKey
		if f.modelsSay != nil {
			has = *f.modelsSay
		}
		f.mu.Unlock()
		js(w, 200, core.InferenceModels{DefaultModel: "claude", APIKey: has, SetupURL: fakeSetupURL})
	})
	mux.HandleFunc("POST /api/v1/inference", func(w http.ResponseWriter, r *http.Request) {
		var in core.InferenceRequest
		_ = json.NewDecoder(r.Body).Decode(&in)
		f.mu.Lock()
		defer f.mu.Unlock()
		if in.Background {
			f.background++
			if !f.hasKey {
				f.refused++
				js(w, 403, map[string]any{"error": "Automatic requests need your Anthropic API key.", "code": "api_key_required", "setup_url": fakeSetupURL})
				return
			}
		} else {
			f.person++
		}
		js(w, 200, core.InferenceReply{Text: `{"files": []}`})
	})
	f.Server = httptest.NewServer(mux)
	t.Cleanup(f.Close)
	return f
}

func (f *fakePocketAI) counts() (background, person, refused int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.background, f.person, f.refused
}

func (f *fakePocketAI) set(fn func(*fakePocketAI)) {
	f.mu.Lock()
	defer f.mu.Unlock()
	fn(f)
}

func newKeyTester(t *testing.T) (*tester, *fakePocketAI) {
	ai := newFakePocketAI(t)
	tt, _ := newTesterWith(t, func(s *Server) {
		s.core = core.New(ai.URL, core.Options{Token: "app", UserAgent: "test"})
	})
	return tt, ai
}

func (tt *tester) syncNow(who string) *syncResult {
	tt.t.Helper()
	for i := 0; i < 200; i++ {
		var out struct {
			Busy   bool        `json:"busy"`
			Result *syncResult `json:"result"`
		}
		tt.do(who, "POST", "/sync", nil, &out)
		if !out.Busy {
			return out.Result
		}
		time.Sleep(20 * time.Millisecond)
	}
	tt.t.Fatal("sync stays busy")
	return nil
}

// waitStatus waits for the pull request's newest walkthrough to reach status.
func (tt *tester) waitStatus(who string, id int64, status string) map[string]any {
	tt.t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	var page map[string]any
	for time.Now().Before(deadline) {
		page = nil
		tt.do(who, "GET", "/pulls/"+itoa64(id), nil, &page)
		if b, ok := page["building"].(map[string]any); ok && b["status"] == status {
			return page
		}
		if status == store.WalkReady {
			if w, ok := page["walkthrough"].(map[string]any); ok && w["status"] == status && page["building"] == nil {
				return page
			}
		}
		time.Sleep(30 * time.Millisecond)
	}
	tt.t.Fatalf("never %s: %v", status, page["building"])
	return nil
}

func (tt *tester) onlyPull(who string) int64 {
	tt.t.Helper()
	var list struct {
		Pulls []store.Pull `json:"pulls"`
	}
	tt.do(who, "GET", "/pulls", nil, &list)
	if len(list.Pulls) != 1 {
		tt.t.Fatalf("pulls: %+v", list.Pulls)
	}
	return list.Pulls[0].ID
}

// Without an API key, the sync's walkthrough waits (no AI asked), Settings
// says it is paused, Make walkthrough still works on the subscription, and
// once a key is added the sync makes the automatic one in the background.
func TestAutoWalkWaitsForAPIKey(t *testing.T) {
	tt, ai := newKeyTester(t)
	const alice = "alice@example.com"
	if code := tt.do(alice, "PUT", "/settings", map[string]any{"github_token": "ghp_test", "auto_walk": "requested"}, nil); code != 200 {
		t.Fatalf("settings %d", code)
	}
	tt.syncNow(alice)
	id := tt.onlyPull(alice)
	page := tt.waitStatus(alice, id, store.WalkNeedsKey)
	b := page["building"].(map[string]any)
	if b["setup_url"] != fakeSetupURL || b["error"] != needsKeyMsg || b["origin"] != store.WalkByApp {
		t.Fatalf("building: %v", b)
	}
	if page["walkthrough"] != nil {
		t.Fatalf("a waiting walkthrough is shown: %v", page["walkthrough"])
	}
	if bg, p, _ := ai.counts(); bg != 0 || p != 0 {
		t.Fatalf("AI asked while there is no key: background %d, person %d", bg, p)
	}
	var auto struct {
		Paused   bool   `json:"paused"`
		SetupURL string `json:"setup_url"`
	}
	tt.do(alice, "GET", "/ai/auto", nil, &auto)
	if !auto.Paused || auto.SetupURL != fakeSetupURL {
		t.Fatalf("ai/auto: %+v", auto)
	}

	// another sync starts nothing new
	tt.syncNow(alice)
	var versions []map[string]any
	page = tt.waitStatus(alice, id, store.WalkNeedsKey)
	raw, _ := json.Marshal(page["versions"])
	_ = json.Unmarshal(raw, &versions)
	if len(versions) != 1 {
		t.Fatalf("versions: %v", versions)
	}

	// Make walkthrough: the person asked, so it runs without a key
	if code := tt.do(alice, "POST", "/pulls/"+itoa64(id)+"/walkthrough", nil, nil); code != http.StatusAccepted {
		t.Fatalf("rewalk %d", code)
	}
	page = tt.waitStatus(alice, id, store.WalkReady)
	if w := page["walkthrough"].(map[string]any); w["origin"] != store.WalkByPerson || w["ai"] != "pocket" {
		t.Fatalf("walkthrough: origin %v ai %v", w["origin"], w["ai"])
	}
	if bg, p, _ := ai.counts(); bg != 0 || p == 0 {
		t.Fatalf("person walkthrough: background %d, person %d", bg, p)
	}
	tt.do(alice, "GET", "/pulls/"+itoa64(id), nil, &page)
	if n := len(page["versions"].([]any)); n != 1 {
		t.Fatalf("the waiting walkthrough was not replaced: %d versions", n)
	}
}

// Pocket AI said there is a key, but refuses the walkthrough's first request:
// it stops at once, waits for a key, and the person is paused.
func TestAutoWalkRefusedMidway(t *testing.T) {
	tt, ai := newKeyTester(t)
	const alice = "alice@example.com"
	yes := true
	ai.set(func(f *fakePocketAI) { f.modelsSay = &yes })
	if code := tt.do(alice, "PUT", "/settings", map[string]any{"github_token": "ghp_test", "auto_walk": "requested"}, nil); code != 200 {
		t.Fatalf("settings %d", code)
	}
	tt.syncNow(alice) // saving the token synced already
	id := tt.onlyPull(alice)
	page := tt.waitStatus(alice, id, store.WalkNeedsKey)
	if b := page["building"].(map[string]any); b["setup_url"] != fakeSetupURL {
		t.Fatalf("building: %v", b)
	}
	if bg, p, refused := ai.counts(); bg != 1 || refused != 1 || p != 0 {
		t.Fatalf("calls after the refusal: background %d refused %d person %d", bg, refused, p)
	}
	u, _ := tt.s.store.GetUserByEmail(context.Background(), alice)
	tt.s.keyMu.Lock()
	k := tt.s.keys[u.ID]
	tt.s.keyMu.Unlock()
	if k.has || k.setupURL != fakeSetupURL {
		t.Fatalf("not paused: %+v", k)
	}

	// the key is added: Settings asks afresh, the next sync makes it in the background
	ai.set(func(f *fakePocketAI) { f.hasKey = true; f.modelsSay = nil })
	var auto struct {
		Paused bool `json:"paused"`
	}
	tt.do(alice, "GET", "/ai/auto", nil, &auto)
	if auto.Paused {
		t.Fatal("still paused with a key")
	}
	if r := tt.syncNow(alice); r == nil || r.Queued != 1 {
		t.Fatalf("sync with a key: %+v", r)
	}
	page = tt.waitStatus(alice, id, store.WalkReady)
	if w := page["walkthrough"].(map[string]any); w["origin"] != store.WalkByApp {
		t.Fatalf("origin %v", w["origin"])
	}
	if bg, p, _ := ai.counts(); bg < 2 || p != 0 {
		t.Fatalf("automatic walkthrough with a key: background %d person %d", bg, p)
	}
}

// The origin is stored with the walkthrough, so a restart keeps it; a person
// asking while an automatic one waits for its turn makes it theirs.
func TestWalkOriginKept(t *testing.T) {
	tt, _ := newTester(t)
	ctx := context.Background()
	u, _ := tt.s.store.GetUserByEmail(ctx, "alice@example.com")
	p := &store.Pull{UserID: u.ID, Repo: "acme/shop", Number: 7, Reason: store.ReasonAdded, State: "open", HeadSHA: "h1", BaseSHA: "b1"}
	if err := tt.s.store.SavePull(ctx, p); err != nil {
		t.Fatal(err)
	}
	if p.ID == 0 {
		got, err := tt.s.store.GetPullByRef(ctx, u.ID, "acme/shop", 7)
		if err != nil {
			t.Fatal(err)
		}
		p = got
	}
	w1, err := tt.s.store.CreateWalk(ctx, u.ID, p.ID, "h1", "b1", "")
	if err != nil || w1.Origin != store.WalkByApp {
		t.Fatalf("default origin: %v %v", w1, err)
	}
	w2, err := tt.s.store.CreateWalk(ctx, u.ID, p.ID, "h1", "b1", store.WalkByPerson)
	if err != nil || w2.Origin != store.WalkByPerson {
		t.Fatalf("person origin: %v %v", w2, err)
	}
	left, err := tt.s.store.UnfinishedWalks(ctx)
	if err != nil || len(left) != 2 || left[0].Origin != store.WalkByApp || left[1].Origin != store.WalkByPerson {
		t.Fatalf("unfinished: %v %v", left, err)
	}

	// busy with an automatic one; a person asks → it becomes theirs
	if err := tt.s.store.SetWalkProgress(ctx, w2.ID, store.WalkReady, ""); err != nil {
		t.Fatal(err)
	}
	w3, err := tt.s.store.CreateWalk(ctx, u.ID, p.ID, "h1", "b1", store.WalkByApp)
	if err != nil {
		t.Fatal(err)
	}
	tt.s.walkMu.Lock()
	tt.s.walkBusy[p.ID] = true
	tt.s.walkMu.Unlock()
	got, err := tt.s.queueWalk(ctx, u.ID, p, store.WalkByPerson)
	if err != nil || got.ID != w3.ID || got.Origin != store.WalkByPerson {
		t.Fatalf("queued by hand: %+v %v", got, err)
	}
	again, _ := tt.s.store.GetWalk(ctx, u.ID, w3.ID)
	if again.Origin != store.WalkByPerson {
		t.Fatalf("stored origin %q", again.Origin)
	}

	// a waiting walkthrough is replaced by the next one
	wait, err := tt.s.store.CreateWaitingWalk(ctx, u.ID, p.ID, "h2", "b1", needsKeyMsg, fakeSetupURL)
	if err != nil || wait.Status != store.WalkNeedsKey || wait.SetupURL != fakeSetupURL {
		t.Fatalf("waiting: %+v %v", wait, err)
	}
	if ids, _ := tt.s.store.WaitingPulls(ctx, u.ID); len(ids) != 1 || ids[0] != p.ID {
		t.Fatalf("waiting pulls %v", ids)
	}
	if _, err := tt.s.store.CreateWalk(ctx, u.ID, p.ID, "h2", "b1", store.WalkByApp); err != nil {
		t.Fatal(err)
	}
	if _, err := tt.s.store.GetWalk(ctx, u.ID, wait.ID); err == nil {
		t.Fatal("the waiting walkthrough is still there")
	}
	if ids, _ := tt.s.store.WaitingPulls(ctx, u.ID); len(ids) != 0 {
		t.Fatalf("waiting pulls after %v", ids)
	}
}
