-- Who started a walkthrough: 'person' (pressed Make walkthrough, added the pull
-- request) or 'auto' (the sync, a restart). Pocket AI runs automatic ones only
-- on the person's Anthropic API key; without one the walkthrough waits
-- ('needs_key') with the address where the key is added.
ALTER TABLE walkthroughs ADD COLUMN origin TEXT NOT NULL DEFAULT 'auto';
ALTER TABLE walkthroughs ADD COLUMN setup_url TEXT NOT NULL DEFAULT '';
