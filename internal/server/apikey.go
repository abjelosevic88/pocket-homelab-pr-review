package server

import (
	"context"
	"sync"
	"time"

	core "github.com/abjelosevic88/pocket-homelab-core/sdk"
	"github.com/abjelosevic88/pocket-homelab-pr-review/internal/store"
	"github.com/abjelosevic88/pocket-homelab-pr-review/internal/walk"
)

// Automatic walkthroughs (the sync, a restart) are work the app does by
// itself, so Pocket AI makes them only on the person's own Anthropic API key;
// a Claude subscription is for what the person asks for. Without a key the
// walkthrough waits (store.WalkNeedsKey) with the link to add one, no more
// automatic ones are tried until there is a key, and Make walkthrough still
// works.

// needsKeyMsg is what a waiting walkthrough says.
const needsKeyMsg = "Automatic walkthroughs need an Anthropic API key in Pocket AI."

// keyRecheck is how long what Pocket AI said about the key is trusted.
const keyRecheck = 5 * time.Minute

type keyState struct {
	has      bool
	setupURL string
	at       time.Time
}

// setKey remembers whether the person has an API key in Pocket AI.
func (s *Server) setKey(uid int64, has bool, setupURL string) {
	s.keyMu.Lock()
	defer s.keyMu.Unlock()
	if s.keys == nil {
		s.keys = map[int64]keyState{}
	}
	if setupURL == "" {
		setupURL = s.keys[uid].setupURL
	}
	s.keys[uid] = keyState{has: has, setupURL: setupURL, at: s.now()}
}

// autoKey reports whether automatic walkthroughs can run for the person
// (and where to add a key when not). pocket gives the person's Pocket AI
// client (nil = not Pocket AI: nothing to ask). Pocket AI's answer is kept a
// few minutes unless fresh; when it cannot be asked the walkthrough is tried
// and a refusal says so.
func (s *Server) autoKey(ctx context.Context, uid int64, pocket func() *core.InferenceClient, fresh bool) (bool, string) {
	if !fresh {
		s.keyMu.Lock()
		k, ok := s.keys[uid]
		s.keyMu.Unlock()
		if ok && s.now().Sub(k.at) < keyRecheck {
			return k.has, k.setupURL
		}
	}
	c := pocket()
	if c == nil {
		return true, ""
	}
	mc, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	m, err := c.Models(mc)
	if err != nil {
		s.log.Debug("pocket ai: models", "err", err)
		return true, ""
	}
	// a Pocket AI from before API keys says neither, and runs everything
	has := m.APIKey || m.SetupURL == ""
	s.setKey(uid, has, m.SetupURL)
	return has, m.SetupURL
}

// autoKeyFor is autoKey with the person's AI settings.
func (s *Server) autoKeyFor(ctx context.Context, uid int64, st store.Settings, fresh bool) (bool, string) {
	if s.testAI != nil {
		return true, ""
	}
	return s.autoKey(ctx, uid, func() *core.InferenceClient {
		if cl, _, _ := s.aiFor(ctx, uid, st); cl != nil {
			return cl.Pocket
		}
		return nil
	}, fresh)
}

// waitForKey marks a walkthrough as waiting for an API key.
func (s *Server) waitForKey(ctx context.Context, id int64, setupURL string) {
	s.log.Info("walkthrough waits for an Anthropic API key", "walkthrough", id)
	_ = s.store.WaitForKey(context.WithoutCancel(ctx), id, needsKeyMsg, setupURL)
}

// keyGuard stops a walkthrough's AI calls at the first API-key refusal
// (the rest would be refused too) and remembers it.
type keyGuard struct {
	ai  walk.AI
	mu  sync.Mutex
	err *core.APIKeyRequiredError
}

func (g *keyGuard) Complete(ctx context.Context, system, user string, json bool) (string, error) {
	g.mu.Lock()
	refused := g.err
	g.mu.Unlock()
	if refused != nil {
		return "", refused
	}
	out, err := g.ai.Complete(ctx, system, user, json)
	if k, ok := core.IsAPIKeyRequired(err); ok {
		g.mu.Lock()
		if g.err == nil {
			g.err = k
		}
		g.mu.Unlock()
	}
	return out, err
}

// refusal is the API-key refusal seen, if any (nil-safe).
func (g *keyGuard) refusal() *core.APIKeyRequiredError {
	if g == nil {
		return nil
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.err
}
