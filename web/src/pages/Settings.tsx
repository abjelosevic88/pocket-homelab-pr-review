import { AskButton } from '../components/AskButton'
import React, { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, V1 } from '../lib/api'
import { useApp } from '../lib/app-context'
import type { APIToken, ConnMode, Settings as SettingsT, User } from '../lib/types'
import { DATE_FORMATS, TIME_FORMATS, fmtBytes, fmtDateTime, type DateFormat, type TimeFormat } from '../lib/format'
import { Avatar, Confirm, CoreHint, Field, Loading, Modal, Segmented, SettingRow, Switch, Tabs, useAsync, useIsMobile, useToast } from '../components/ui'
import { Icon } from '../components/icons'
import { Select } from '../components/Select'
import { ShortcutsSheet } from '../components/ShortcutsSheet'
import { PocketModelSelect } from '../components/PocketModelSelect'
import { PeopleEditor, type SlackPerson } from '../components/SlackCopy'

type TabId = 'github' | 'walk' | 'slack' | 'notify' | 'apps' | 'ai' | 'profile' | 'people' | 'tokens' | 'data' | 'about'

const TABS: { id: TabId; label: string; icon: string; sub: string }[] = [
  { id: 'github', label: 'GitHub', icon: 'github', sub: 'Your GitHub token, and which pull requests come onto your list by themselves.' },
  { id: 'walk', label: 'Walkthroughs', icon: 'steps', sub: 'When walkthroughs are made, in which language, and hints for the order.' },
  { id: 'slack', label: 'Slack', icon: 'slack', sub: 'The people you @mention in a Slack message, and how Pocket AI writes it. Copied to paste in Slack; nothing is sent from here.' },
  { id: 'notify', label: 'Notifications', icon: 'bell', sub: 'A push when someone asks for your review, or when a walkthrough is ready.' },
  { id: 'apps', label: 'Connected apps', icon: 'layers', sub: 'Pocket AI: hand your review comments to a coding agent, and see the order an agent edited the files in.' },
  { id: 'ai', label: 'AI', icon: 'sparkles', sub: 'Who writes the walkthroughs and answers your questions: Pocket AI through Core, or your own OpenAI key.' },
  { id: 'profile', label: 'Profile', icon: 'user', sub: 'Your name, email and password.' },
  { id: 'people', label: 'People', icon: 'users', sub: 'Everyone who has an account on this box.' },
  { id: 'tokens', label: 'API & shortcuts', icon: 'key', sub: 'Personal tokens for Homepage widgets, scripts and other tools.' },
  { id: 'data', label: 'Backup & data', icon: 'database', sub: 'Download the database, export or import what you looked at, your comments and reviews.' },
  { id: 'about', label: 'About', icon: 'info', sub: 'Version, numbers and the server.' },
]

export default function Settings() {
  const { tab: raw } = useParams()
  const navigate = useNavigate()
  const mobile = useIsMobile()
  const tab: TabId = TABS.find(t => t.id === raw)?.id || 'github'
  const current = TABS.find(t => t.id === tab)!
  const go = (id: TabId) => navigate(`/settings/${id}`, { replace: true })
  useEffect(() => { document.querySelector('.set-content')?.scrollTo({ top: 0 }) }, [tab])
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.modal-backdrop, .menu, .sel-pop')) navigate('/') }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [navigate])
  return (
    <div className="set-page">
      <header className="set-header">
        <button type="button" className="btn ghost icon-only" aria-label="Back" title="Back (esc)" onClick={() => navigate('/')}><Icon name="chevron-left" size={18} /></button>
        <img src="/favicon.svg" alt="" width={24} height={24} className="set-logo" />
        <h1>Settings</h1>
        <span style={{ flex: 1 }} />
        <AskButton />
      </header>
      {mobile && <div className="set-tabs-mobile"><Tabs tabs={TABS.map(t => ({ id: t.id, label: t.label, icon: t.icon }))} value={tab} onChange={go} /></div>}
      <div className="set-body">
        {!mobile && (
          <nav className="set-nav" aria-label="Settings sections">
            {TABS.map(t => (
              <button key={t.id} type="button" className={`set-nav-item ${t.id === tab ? 'active' : ''}`} aria-current={t.id === tab ? 'page' : undefined} onClick={() => go(t.id)}>
                <Icon name={t.icon} size={16} />{t.label}
              </button>
            ))}
          </nav>
        )}
        <main className="set-content">
          <div className="set-inner" key={tab}>
            <div className="set-title"><h2>{current.label}</h2><p>{current.sub}</p></div>
            {tab === 'github' && <GitHubTab />}
            {tab === 'walk' && <WalkTab />}
            {tab === 'slack' && <SlackTab />}
            {tab === 'notify' && <Notifications />}
            {tab === 'apps' && <Integrations />}
            {tab === 'ai' && <AITab />}
            {tab === 'profile' && <Profile />}
            {tab === 'people' && <Users />}
            {tab === 'tokens' && <Tokens />}
            {tab === 'data' && <Data />}
            {tab === 'about' && <About />}
          </div>
        </main>
      </div>
    </div>
  )
}

function Section({ title, sub, icon, actions, children }: { title: React.ReactNode; sub?: React.ReactNode; icon?: string; actions?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="set-section">
      <div className="set-section-head">
        {icon && <span className="set-app-ico"><Icon name={icon} size={17} /></span>}
        <div className="grow"><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
        {actions && <div className="row">{actions}</div>}
      </div>
      {children && <div className="set-section-body">{children}</div>}
    </section>
  )
}

function useSettingsForm() {
  const { settings, setSettings, user } = useApp()
  const { toast } = useToast()
  const [f, setF] = useState<SettingsT | null>(settings)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!f && settings) setF(settings) }, [settings]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (patch?: Partial<SettingsT>) => {
    if (!f) return
    setBusy(true)
    try { const s = await api.put<SettingsT>(`${V1}/settings`, { ...f, ...patch }); setSettings(s); setF(s); toast('Saved') } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(false) }
  }
  return { f, setF, save, busy, isAdmin: user?.role === 'admin' }
}

function useTester() {
  const [test, setTest] = useState<Record<string, string>>({})
  const run = async (which: string, url: string, key: string, extra: Record<string, string> = {}) => {
    setTest(t => ({ ...t, [which]: 'testing…' }))
    try { const r = await api.post<{ ok: boolean; message?: string; error?: string }>(`${V1}/integrations/test`, { which, url, key, ...extra }); setTest(t => ({ ...t, [which]: r.ok ? `✓ ${r.message}` : `✕ ${r.error}` })) } catch (e) { setTest(t => ({ ...t, [which]: `✕ ${(e as Error).message}` })) }
  }
  const status = (which: string) => <span className={`small ${test[which]?.startsWith('✓') ? 'ok' : test[which]?.startsWith('✕') ? 'bad' : 'muted'}`}>{test[which]}</span>
  return { run, status }
}

function GitHubTab() {
  const { f, setF, save, busy } = useSettingsForm()
  const { run, status } = useTester()
  const [adv, setAdv] = useState(false)
  if (!f) return <Loading />
  return (
    <div className="stack loose">
      <Section title="Your GitHub" icon="github" actions={<span className={`badge ${f.github_configured ? 'ok' : ''}`}>{f.github_configured ? (f.github_login ? '@' + f.github_login : 'token saved') : 'not connected'}</span>}
        sub="PR Review reads pull requests and sends your reviews with your own token. Nobody else on this box can use it.">
        <SettingRow title="Token" stack help={<>Make one at <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">github.com → Settings → Developer settings → Fine-grained tokens</a>: the repositories you review, with <b>Pull requests: read and write</b> and <b>Contents: read</b>. A classic token with <code>repo</code> works too.</>}>
          <input value={f.github_token} onChange={e => setF({ ...f, github_token: e.target.value })} autoComplete="off" placeholder="github_pat_…" />
        </SettingRow>
        {adv || f.github_api_url ? (
          <SettingRow title="GitHub Enterprise" stack help="The API address of your own GitHub, like https://github.example.com/api/v3. Empty = github.com.">
            <input value={f.github_api_url} onChange={e => setF({ ...f, github_api_url: e.target.value })} placeholder="https://api.github.com" />
          </SettingRow>
        ) : <button type="button" className="conn-advanced" onClick={() => setAdv(true)}>Advanced: GitHub Enterprise</button>}
        <div className="row wrap">
          <button type="button" className="btn" onClick={() => run('github', f.github_api_url, f.github_token)} disabled={!f.github_token}>Test the token</button>{status('github')}
          {f.github_configured && <button type="button" className="btn ghost sm danger-text" onClick={() => save({ github_token: '' })}>Disconnect</button>}
        </div>
      </Section>
      <Section title="Your list" icon="inbox" sub="Checked every five minutes. Closed and merged pull requests move to “Closed and merged” by themselves.">
        <SettingRow title="Ask for my review" help="Pull requests where GitHub asks you (or your team) to review."><Switch checked={f.sync_requested} onChange={v => setF({ ...f, sync_requested: v })} label="Requested" /></SettingRow>
        <SettingRow title="Mine" help="Pull requests you opened — to read your own change as a reviewer will."><Switch checked={f.sync_authored} onChange={v => setF({ ...f, sync_authored: v })} label="Mine" /></SettingRow>
        <SettingRow title="Reviewed before" help="Open pull requests you reviewed, so you see when they change."><Switch checked={f.sync_reviewed} onChange={v => setF({ ...f, sync_reviewed: v })} label="Reviewed" /></SettingRow>
        <SettingRow title="Leave out drafts"><Switch checked={f.exclude_drafts} onChange={v => setF({ ...f, exclude_drafts: v })} label="Leave out drafts" /></SettingRow>
        <SettingRow title="Only these" stack help="Repositories (owner/name) or whole owners, separated by spaces. Empty = everywhere your token reaches.">
          <input value={f.sync_repos} onChange={e => setF({ ...f, sync_repos: e.target.value })} placeholder="athenastudio/athena acme" />
        </SettingRow>
      </Section>
      <div className="row"><button type="button" className="btn primary" onClick={() => save()} disabled={busy}>Save changes</button></div>
    </div>
  )
}

function WalkTab() {
  const { f, setF, save, busy, isAdmin } = useSettingsForm()
  const { data: auto } = useAsync(() => api.get<{ paused: boolean; setup_url: string }>(`${V1}/ai/auto`), [])
  if (!f) return <Loading />
  return (
    <div className="stack loose">
      <Section title="Making them" icon="steps" sub="A walkthrough puts the changes in the order to read them — the data first, then what reads and writes it, the logic, the routes, the configuration, the screens — with one sentence per file. Every changed line is in it exactly once.">
        <SettingRow title="By themselves for" help="New commits make a new walkthrough too (at most every 30 minutes); you can always make one by hand.">
          <Segmented size="sm" value={f.auto_walk} onChange={v => setF({ ...f, auto_walk: v })} options={[{ value: 'requested', label: 'Asked to review' }, { value: 'all', label: 'Everything' }, { value: 'off', label: 'Only by hand' }]} />
        </SettingRow>
        {auto?.paused && f.auto_walk !== 'off' && (
          <div className="callout warn">
            <Icon name="key" size={15} />
            <div>
              Automatic walkthroughs are paused until you add an API key (Anthropic, OpenAI or Google) in Pocket AI.{' '}
              {auto.setup_url && <><a href={auto.setup_url} target="_blank" rel="noreferrer">Set it up →</a>{' '}</>}
              Making one by hand still works.
            </div>
          </div>
        )}
        <SettingRow title="Language" help="Of the sentences and the overview. Empty = English."><input value={f.walk_language} onChange={e => setF({ ...f, walk_language: e.target.value })} placeholder="English" className="set-short" /></SettingRow>
        <SettingRow title="Hints for the order" stack help={<>How your codebases are put together, in plain words — the AI follows them, e.g. “migrations are in packages/db/migrations; the chatbot's tools live in apps/chatbot/*.yaml and come after the routes”. A repository can also have its own <code>.pocket/review.yml</code> (see the README).</>}>
          <textarea rows={4} value={f.walk_hints} onChange={e => setF({ ...f, walk_hints: e.target.value })} />
        </SettingRow>
      </Section>
      <Section title="Reading them" icon="eye">
        <SettingRow title="A pull request opens on"><Segmented size="sm" value={f.open_view} onChange={v => setF({ ...f, open_view: v })} options={[{ value: 'steps', label: 'Walkthrough' }, { value: 'built', label: 'As it was built' }, { value: 'files', label: 'All files' }]} /></SettingRow>
        <SettingRow title="Wrap long lines" help="Instead of scrolling sideways in the diff."><Switch checked={f.diff_wrap} onChange={v => setF({ ...f, diff_wrap: v })} label="Wrap lines" /></SettingRow>
        <SettingRow title="Test files count as looked at" help="When you open a pull request, its test files are marked as looked at by themselves — again after new commits change them. Uncheck one to read it."><Switch checked={!!f.auto_view_tests} onChange={v => setF({ ...f, auto_view_tests: v })} label="Mark test files" /></SettingRow>
      </Section>
      <Section title="Dates" icon="calendar">
        <SettingRow title="Date format"><Select ariaLabel="Date format" value={f.date_format} onChange={v => setF({ ...f, date_format: v as DateFormat })} options={DATE_FORMATS.map(d => ({ value: d.id, label: d.label }))} /></SettingRow>
        <SettingRow title="Time format"><Select ariaLabel="Time format" value={f.time_format} onChange={v => setF({ ...f, time_format: v as TimeFormat })} options={TIME_FORMATS.map(d => ({ value: d.id, label: d.label }))} /></SettingRow>
        {isAdmin && <SettingRow title="App title" help="Shown in the sidebar for everyone on this box."><input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></SettingRow>}
      </Section>
      <div className="row"><button type="button" className="btn primary" onClick={() => save()} disabled={busy}>Save changes</button></div>
    </div>
  )
}

function SlackTab() {
  const { toast } = useToast()
  const [conf, setConf] = useState<{ people: SlackPerson[]; prompt: string; default_prompt: string } | null>(null)
  const [how, setHow] = useState('')
  const [v, setV] = useState(0)
  useEffect(() => { api.get<{ people: SlackPerson[]; prompt: string; default_prompt: string }>(`${V1}/slack`).then(c => { setConf(c); setHow(c.prompt || c.default_prompt) }).catch(e => toast(String(e), 'err'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const put = async (body: object, msg: string) => {
    try { const c = await api.put<typeof conf>(`${V1}/slack`, body); setConf(c); setV(n => n + 1); toast(msg, 'ok'); return c } catch (e) { toast(e instanceof Error ? e.message : String(e), 'err'); return null }
  }
  if (!conf) return <Loading />
  return (
    <div className="stack loose">
      <Section title="People to mention" icon="users" sub={<>Add the people you work with once, then pick them in <b>Message for Slack</b> (the share button on a pull request). Use their name as Slack shows it. Give a <b>Slack handle</b> when @Name does not turn into a mention, and a <b>GitHub login</b> to have them picked by themselves when GitHub waits on their review.</>}>
        <PeopleEditor key={v} people={conf.people} onSave={l => put({ people: l }, `Saved: ${l.length} ${l.length === 1 ? 'person' : 'people'}`)} />
      </Section>
      <Section title="How Pocket AI writes it" icon="sparkles" sub="The line about the pull request, before the link. Used for every pull request.">
        <textarea rows={3} value={how} onChange={e => setHow(e.target.value)} maxLength={2000} />
        <div className="row">
          <button type="button" className="btn primary sm" onClick={() => put({ prompt: how }, 'Saved')} disabled={how.trim() === (conf.prompt || conf.default_prompt)}>Save</button>
          {conf.prompt && <button type="button" className="btn sm" onClick={async () => { const c = await put({ prompt: '' }, 'Back to the default'); if (c) setHow(c.default_prompt) }}>Back to the default</button>}
        </div>
      </Section>
    </div>
  )
}

function Notifications() {
  const { f, setF, save, busy } = useSettingsForm()
  const { run, status } = useTester()
  if (!f) return <Loading />
  return (
    <div className="stack loose">
      <Section title="Push" icon="bell" actions={<span className={`badge ${f.notify_configured ? 'ok' : ''}`}>{f.notify_configured ? 'on' : 'not set'}</span>}
        sub={<>Where pushes go: an Apprise gateway (<code>…/notify/&lt;key&gt;</code>), an ntfy topic URL, or any webhook that takes JSON.</>}>
        <SettingRow title="URL" stack><input value={f.notify_url} onChange={e => setF({ ...f, notify_url: e.target.value })} placeholder="http://apprise:8000/notify/pr-review" /></SettingRow>
        <SettingRow title="Format"><Segmented value={f.notify_format} onChange={v => setF({ ...f, notify_format: v })} options={[{ value: 'apprise', label: 'Apprise' }, { value: 'ntfy', label: 'ntfy' }, { value: 'json', label: 'JSON' }]} size="sm" /></SettingRow>
      </Section>
      <Section title="When" icon="clock">
        <SettingRow title="Someone asks for my review" help="Once per pull request, when it comes onto your list."><Switch checked={f.notify_requested} onChange={v => setF({ ...f, notify_requested: v })} label="Review asked" /></SettingRow>
        <SettingRow title="A walkthrough is ready" help="Handy for large pull requests."><Switch checked={f.notify_ready} onChange={v => setF({ ...f, notify_ready: v })} label="Walkthrough ready" /></SettingRow>
      </Section>
      <div className="row wrap">
        <button type="button" className="btn primary" onClick={() => save()} disabled={busy}>Save changes</button>
        <button type="button" className="btn" onClick={() => run('notify', f.notify_url, '', { format: f.notify_format })} disabled={!f.notify_url}><Icon name="mail" size={15} />Send a test</button>
        {status('notify')}
      </div>
    </div>
  )
}

function Integrations() {
  const { f, setF, save, busy } = useSettingsForm()
  const { run, status } = useTester()
  if (!f) return <Loading />
  const coreOn = f.core_configured && f.core_registered !== false
  const eff = (m: ConnMode): ConnMode => !coreOn && m === 'core' ? 'off' : m
  return (
    <div className="stack loose">
      <div className="callout info"><Icon name="info" size={15} /><div>This connection is yours. Through <b>Pocket Core</b> PR Review reaches your Pocket AI as you, with nothing to paste (switch it off for yourself in Pocket Core → Settings → Apps acting for me); <b>Direct</b> uses a URL and an API token you enter.{!coreOn && <CoreHint />}</div></div>
      <Section title="Pocket AI — a coding agent for your comments" icon="bot" actions={connBadge(eff(f.ai_mode), f.ai_via)}
        sub="“Hand it to a coding agent” prepares a conversation with Claude Code or Codex in the repository's folder, on the pull request's branch, with your comments — you read it in Pocket AI and press send. And when an agent in Pocket AI made the pull request, “As it was built” shows the order it edited the files in, and the walkthrough follows it.">
        <Connection app="Pocket AI" mode={f.ai_mode} via={f.ai_via} detail={f.ai_detail} core={coreOn} hasToken={!!f.ai_token}
          onMode={m => save({ ai_mode: m })} onDisconnect={() => save({ ai_url: '', ai_token: '' })}
          test={<><button type="button" className="btn sm" onClick={() => run('ai', f.ai_url, f.ai_token)}>Test connection</button>{status('ai')}</>}
          direct={<div className="two-col tight">
            <Field label="URL" help="Inside Docker use http://host.docker.internal:8195."><input value={f.ai_url} onChange={e => setF({ ...f, ai_url: e.target.value })} placeholder="http://host.docker.internal:8195" /></Field>
            <Field label="API token" help="Pocket AI → Settings → API & shortcuts"><input value={f.ai_token} onChange={e => setF({ ...f, ai_token: e.target.value })} autoComplete="off" /></Field>
          </div>} />
      </Section>
      <Section title="Other Pocket apps" icon="layers" sub="PR Review offers your reviews to the rest of the box through Pocket Core: Pocket Projects opens a pull request's walkthrough from an issue, Pocket Day writes the reviews you sent into your journal, a dashboard shows what waits for you.">
        <dl className="set-dl">
          <div><dt>prs:read</dt><dd className="muted">The pull requests on your list, their walkthroughs, and the reviews you sent each day.</dd></div>
          <div><dt>prs:write</dt><dd className="muted">Add a pull request to your list and make its walkthrough. It never sends a review for you.</dd></div>
        </dl>
      </Section>
      <div className="row"><button type="button" className="btn primary" onClick={() => save()} disabled={busy}>Save changes</button></div>
    </div>
  )
}

function AITab() {
  const { f, setF, save, busy } = useSettingsForm()
  const { run, status } = useTester()
  const { data: ai } = useAsync(() => api.get<{ ready: boolean; provider: string; detail: string }>(`${V1}/ai/status`), [])
  if (!f) return <Loading />
  const coreOn = f.core_configured && f.core_registered !== false
  const shown = !coreOn && f.ai_provider === 'pocket' ? 'openai' : (f.ai_provider || 'auto')
  return (
    <div className="stack loose">
      <Section title="What the AI does" icon="sparkles" sub="Reads each file\u2019s diff and writes one sentence about it, puts the changes in reading order and groups them into steps, writes the overview and what to check, and answers your questions about a pull request. Without an AI, walkthroughs are ordered by layer and imports, with plain descriptions.">
        {ai && (ai.ready ? <p className="muted small row" style={{ gap: 6 }}><Icon name="sparkles" size={13} />{ai.provider === 'pocket' ? 'Pocket AI' : 'Your OpenAI key'} is ready.</p>
          : <div className="callout info"><Icon name="info" size={15} /><div>No AI connected{ai.detail ? ` (${ai.detail})` : ''}.{!coreOn && <CoreHint />}</div></div>)}
      </Section>
      <Section title="Provider" icon="sparkles">
        <div className="grid" style={{ gap: 12 }}>
          <Field group label="Who writes" help="Automatic prefers your enabled Pocket AI connection; without one it uses your OpenAI settings.">
            <Select ariaLabel="AI provider" value={shown} onChange={v => setF({ ...f, ai_provider: v as SettingsT['ai_provider'] })} options={[{ value: 'auto', label: coreOn ? 'Automatic — prefer Pocket AI' : 'Automatic' }, { value: 'pocket', label: 'Pocket AI', disabled: !coreOn, hint: coreOn ? undefined : 'needs Pocket Core' }, { value: 'openai', label: 'OpenAI / compatible API' }]} />
          </Field>
          {!coreOn && <CoreHint />}
          {coreOn && shown !== 'openai' && <PocketModelSelect value={f.ai_pocket_model || ''} onChange={v => setF({ ...f, ai_pocket_model: v })} />}
          {(shown === 'openai' || (!coreOn && shown === 'auto')) && <>
            <Field label="OpenAI API key" help="platform.openai.com → API keys. Stored on the server; shown masked."><input value={f.openai_api_key} onChange={e => setF({ ...f, openai_api_key: e.target.value })} autoComplete="off" placeholder="sk-…" /></Field>
            <div className="two-col tight">
              <Field label="Model" help="Default gpt-4o-mini."><input value={f.openai_model} onChange={e => setF({ ...f, openai_model: e.target.value })} placeholder="gpt-4o-mini" /></Field>
              <Field label="Base URL (optional)" help="Ollama, LM Studio, OpenRouter…"><input value={f.openai_base_url} onChange={e => setF({ ...f, openai_base_url: e.target.value })} placeholder="https://api.openai.com/v1" /></Field>
            </div>
          </>}
        </div>
      </Section>
      <div className="row wrap">
        <button type="button" className="btn primary" onClick={() => save()} disabled={busy}>Save changes</button>
        {(shown === 'openai' || (!coreOn && shown === 'auto')) && <><button type="button" className="btn" onClick={() => run('openai', f.openai_base_url, f.openai_api_key)} disabled={!f.openai_api_key}>Test the OpenAI key</button>{status('openai')}</>}
      </div>
    </div>
  )
}

function Connection({ app, mode: saved, via, detail, core, onMode, onDisconnect, hasToken, test, direct }: {
  app: string; mode: ConnMode; via: string; detail: string; core: boolean; onMode: (m: ConnMode) => void; onDisconnect: () => void
  hasToken: boolean; test: React.ReactNode; direct: React.ReactNode
}) {
  const [advanced, setAdvanced] = useState(saved === 'direct')
  const mode: ConnMode = !core && saved === 'core' ? 'off' : saved
  const ok = via !== '' && mode !== 'off'
  const showDirect = !core || mode === 'direct' || advanced
  const line = mode === 'off' ? `Off: PR Review does not use ${app}.`
    : mode === 'core' ? (ok ? `Connected through Pocket Core, as you${detail ? ` (${detail})` : ''}. Nothing to fill in; switch it off for yourself in Pocket Core → Settings → Apps acting for me.` : `Not connected: ${detail}.`)
    : (ok ? `Direct connection with your own ${app} URL and token; use Test connection to check it.` : `Not connected: ${detail || 'add the URL and a token'}.`)
  return (
    <div className="conn-block">
      <div className="conn-mode">
        <Segmented size="sm" value={mode} onChange={m => onMode(m as ConnMode)} options={[
          { value: 'core', label: 'Pocket Core', title: core ? 'Through Pocket Core: per person, nothing to paste' : 'Needs Pocket Core: there is none on this box', disabled: !core },
          ...(showDirect ? [{ value: 'direct', label: 'Direct', title: 'Your own URL and API token' }] : []),
          { value: 'off', label: 'Off' },
        ]} />
        {!showDirect && <button type="button" className="conn-advanced" onClick={() => setAdvanced(true)}>Advanced: connect directly with a URL and key</button>}
      </div>
      <div className={`conn-status ${mode === 'off' ? '' : ok ? 'ok' : 'bad'}`}><span className="dot" />{line}</div>
      {mode === 'direct' && <>
        {direct}
        <div className="row wrap">{test}{hasToken && <button type="button" className="btn sm ghost danger-text" onClick={onDisconnect} title="Remove the saved URL and token">Disconnect</button>}</div>
      </>}
      {mode === 'core' && <div className="row wrap">{test}</div>}
    </div>
  )
}

const connBadge = (mode: ConnMode, via: string) => mode === 'off' ? <span className="badge">off</span>
  : via ? <span className="badge ok">{via === 'core' ? 'Pocket Core' : 'direct'}</span>
  : <span className="badge warn">not connected</span>

function Users() {
  const { user, users, reloadMeta, status } = useApp()
  const { toast } = useToast()
  const [edit, setEdit] = useState<Partial<User> | null>(null)
  const [del, setDel] = useState<User | null>(null)
  const isAdmin = user?.role === 'admin'
  const run = async (fn: () => Promise<unknown>, msg: string) => { try { await fn(); await reloadMeta(); toast(msg) } catch (e) { toast((e as Error).message, 'err') } }
  return (
    <Section title="People on this box" actions={isAdmin && <button type="button" className="btn primary sm" onClick={() => setEdit({ role: 'member' })}><Icon name="plus" size={14} />Add person</button>}
      sub="Everyone signs in with their own account and has their own GitHub token, pull requests, comments and connections. Admins manage accounts; they do not see anyone else’s reviews.">
      <div className="set-people">
        {users.map(u => (
          <div key={u.id} className="set-person">
            <Avatar name={u.name} email={u.email} size={34} />
            <div className="grow">
              <div className="set-person-name">{u.name || <span className="muted">—</span>}{u.id === user?.id && <span className="badge">you</span>}{u.role === 'admin' && <span className="badge accent">admin</span>}</div>
              <div className="muted small ellipsis">{u.email}</div>
            </div>
            {isAdmin && <span className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn ghost sm" onClick={() => setEdit(u)}>Edit</button>{u.id !== user?.id && <button type="button" className="btn ghost sm danger-text" onClick={() => setDel(u)}>Remove</button>}</span>}
          </div>
        ))}
      </div>
      {status?.auth_mode !== 'local' && <p className="muted small mt">Auth mode is <code>{status?.auth_mode}</code>: users are created automatically on first visit; passwords are not used here.</p>}
      {edit && <UserModal user={edit} local={status?.auth_mode === 'local'} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reloadMeta() }} />}
      {del && <Confirm confirmLabel="Remove" title={`Remove ${del.name || del.email}?`} message="Their account is deleted together with their pull requests, walkthroughs, comments and reviews (GitHub keeps what was sent)." onCancel={() => setDel(null)} onConfirm={() => { const d = del; setDel(null); run(() => api.del(`${V1}/users/${d.id}`), 'User removed') }} />}
    </Section>
  )
}

function UserModal({ user, local, onClose, onSaved }: { user: Partial<User>; local: boolean; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast()
  const [f, setF] = useState({ name: user.name || '', email: user.email || '', password: '', role: user.role || 'member' })
  const [busy, setBusy] = useState(false)
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    try { if (user.id) await api.put(`${V1}/users/${user.id}`, f); else await api.post(`${V1}/users`, f); toast(user.id ? 'User saved' : 'User added'); onSaved() } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(false) }
  }
  return (
    <Modal title={user.id ? 'Edit person' : 'Add a person'} onClose={onClose} size="sm">
      <form onSubmit={save} className="grid" style={{ gap: 14 }}>
        <Field label="Name"><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} autoFocus required maxLength={60} /></Field>
        <Field label="Email" help="Used to sign in."><input type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} required /></Field>
        {local && <Field label={user.id ? 'New password (leave empty to keep)' : 'Password'} help="At least 8 characters."><input type="password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} minLength={user.id ? 0 : 8} required={!user.id} autoComplete="new-password" /></Field>}
        <Field group label="Role"><Segmented value={f.role} onChange={v => setF({ ...f, role: v })} options={[{ value: 'member', label: 'Member' }, { value: 'admin', label: 'Admin' }]} /></Field>
        <div className="form-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{user.id ? 'Save' : 'Add person'}</button></div>
      </form>
    </Modal>
  )
}

function Profile() {
  const { user, setUser, status } = useApp()
  const { toast } = useToast()
  const [f, setF] = useState({ name: user?.name || '', email: user?.email || '', current_password: '', new_password: '' })
  const [busy, setBusy] = useState(false)
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    try { setUser(await api.put(`${V1}/auth/me`, f)); setF(x => ({ ...x, current_password: '', new_password: '' })); toast('Profile saved') } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(false) }
  }
  return (
    <form onSubmit={save} className="stack loose">
      <div className="set-profile">
        <Avatar name={user?.name} email={user?.email} size={56} />
        <div className="grow"><h3>{user?.name || user?.email}</h3><p className="muted small">{user?.email} · {user?.role}</p></div>
      </div>
      <Section title="You">
        <div className="stack">
          <Field label="Name"><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Email"><input type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
        </div>
      </Section>
      {status?.auth_mode === 'local' && <Section title="Password" sub="Leave empty to keep the current one."><div className="stack">
        <Field label="Current password"><input type="password" value={f.current_password} onChange={e => setF({ ...f, current_password: e.target.value })} autoComplete="current-password" /></Field>
        <Field label="New password" help="At least 8 characters."><input type="password" value={f.new_password} onChange={e => setF({ ...f, new_password: e.target.value })} autoComplete="new-password" /></Field>
      </div></Section>}
      <div className="row"><button className="btn primary" disabled={busy}>Save changes</button></div>
    </form>
  )
}

function Tokens() {
  const { toast } = useToast()
  const { settings } = useApp()
  const { data, reload } = useAsync(() => api.get<APIToken[]>(`${V1}/tokens`), [])
  const [name, setName] = useState('')
  const [fresh, setFresh] = useState('')
  const [del, setDel] = useState<APIToken | null>(null)
  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    try { const r = await api.post<{ token: string }>(`${V1}/tokens`, { name: name || 'token' }); setFresh(r.token); setName(''); reload() } catch (e) { toast((e as Error).message, 'err') }
  }
  const base = settings?.base_url || window.location.origin
  return (
    <div className="stack loose">
      <Section title="Personal tokens" icon="key" sub={<>Use as <code>Authorization: Bearer &lt;token&gt;</code>. A token acts as you: it can read and change everything, feed a Homepage widget (<code>GET /api/v1/dashboard</code>) or add a card from a Shortcut. See <code>docs/api.md</code>.</>}>
        <form onSubmit={create} className="row mb"><input value={name} onChange={e => setName(e.target.value)} placeholder="Token name (e.g. Homepage)" /><button className="btn primary"><Icon name="plus" size={15} />Create</button></form>
        {fresh && <div className="set-fresh mb"><div className="row"><Icon name="check-circle" size={16} /><b>Copy it now — it is shown once.</b></div><pre className="mono">{fresh}</pre></div>}
        {data && data.length > 0 ? (
          <table className="table compact">
            <thead><tr><th>Name</th><th>Prefix</th><th>Last used</th><th>Created</th><th /></tr></thead>
            <tbody>{data.map(t => <tr key={t.id}><td>{t.name}</td><td className="mono">{t.prefix}…</td><td className="muted">{t.last_used_at ? fmtDateTime(t.last_used_at) : 'never'}</td><td className="muted">{fmtDateTime(t.created_at)}</td><td className="right"><button type="button" className="btn ghost sm danger-text" onClick={() => setDel(t)}>Revoke</button></td></tr>)}</tbody>
          </table>
        ) : <p className="muted">No tokens yet.</p>}
        {del && <Confirm confirmLabel="Revoke" title={`Revoke “${del.name}”?`} message="Anything using this token stops working immediately." onCancel={() => setDel(null)} onConfirm={async () => { await api.del(`${V1}/tokens/${del.id}`); setDel(null); reload() }} />}
      </Section>
      <Section title="Endpoints" icon="code" sub={<>At <code>{base}/api/v1</code>.</>}>
        <dl className="set-dl">
          <div><dt><code>GET /dashboard</code></dt><dd className="muted">What waits for your review, walkthroughs to read, comments not sent — for Homepage.</dd></div>
          <div><dt><code>GET /pulls</code></dt><dd className="muted">Your open pull requests with their walkthroughs and how far you got.</dd></div>
          <div><dt><code>POST /pulls</code></dt><dd className="muted"><code>{'{"url":"https://github.com/owner/repo/pull/12"}'}</code> — add one and make its walkthrough (a bookmarklet: <code>{base}/?add=</code> + the address).</dd></div>
          <div><dt><code>GET /pulls/ID/walkthrough.md</code></dt><dd className="muted">The walkthrough as Markdown.</dd></div>
          <div><dt><code>GET /day/YYYY-MM-DD</code></dt><dd className="muted">The reviews you sent that day — what Pocket Day reads.</dd></div>
        </dl>
      </Section>
    </div>
  )
}

function Data() {
  const { toast } = useToast()
  const { user } = useApp()
  const [busy, setBusy] = useState(false)
  const importJSON = async (file: File) => {
    setBusy(true)
    try { const r = await api.post<{ imported: Record<string, number> }>(`${V1}/import`, JSON.parse(await file.text())); toast('Imported: ' + (Object.entries(r.imported || {}).filter(([, v]) => v > 0).map(([k, v]) => `${v} ${k}`).join(', ') || 'nothing new')); window.dispatchEvent(new CustomEvent('pwr:changed')) } catch (e) { toast((e as Error).message, 'err') } finally { setBusy(false) }
  }
  return (
    <div className="stack loose">
      {user?.role === 'admin' && <Section title="Database backup" icon="database" sub="The whole box, every account — admins only.">
        <p className="muted">A consistent copy of the SQLite database (<code>VACUUM INTO</code>). Restore by stopping the app and replacing <code>pocket-pr-review.db</code> in the data directory.</p>
        <a className="btn primary" href={`${V1}/backup`}><Icon name="download" size={15} />Download database</a>
      </Section>}
      <Section title="Export & import" icon="archive" sub="What only this app knows, as one JSON file: the pull requests you follow, what you looked at, your comments and the reviews you sent (walkthroughs are made again from GitHub). Or the reviews as a CSV. Importing the same file twice adds nothing.">
        <div className="row wrap"><a className="btn" href={`${V1}/export.json`}><Icon name="download" size={15} />Export JSON</a><a className="btn" href={`${V1}/export.csv`}><Icon name="download" size={15} />Reviews CSV</a><label className="btn"><Icon name="upload" size={15} />{busy ? 'Importing…' : 'Import JSON…'}<input type="file" accept="application/json,.json" hidden onChange={e => e.target.files?.[0] && importJSON(e.target.files[0])} /></label></div>
      </Section>
    </div>
  )
}

function About() {
  const { data, error } = useAsync(() => api.get<Record<string, unknown>>(`${V1}/settings/system`), [])
  const [keys, setKeys] = useState(false)
  if (error) return <div className="callout danger"><Icon name="alert" size={15} /><span>{error}</span></div>
  if (!data) return <Loading />
  const counts = (data.counts || {}) as Record<string, number>
  const core = (data.core || {}) as { configured?: boolean; registered?: boolean; url?: string; error?: string }
  const tiles: [string, number | undefined, string][] = [['Pull requests', counts.pulls, 'pull'], ['Walkthroughs', counts.walkthroughs, 'steps'], ['Comments', counts.comments, 'message'], ['Reviews sent', counts.reviews, 'check-circle']]
  const rows: [string, React.ReactNode][] = [
    ['Version', <code key="v">{String(data.version)}</code>],
    ['Uptime', String(data.uptime)],
    ['Runtime', `${String(data.go)} · ${String(data.os)}/${String(data.arch)}`],
    ['Time zone', String(data.timezone)],
    ['Sign-in', String(data.auth_mode)],
    ['Pocket Core', core.configured ? (core.registered ? <span key="c" className="ok">connected · {core.url}</span> : <span key="c" className="bad">{core.error || 'not registered yet'}</span>) : <span key="c" className="muted">not configured</span>],
    ['Database', <span key="db"><code>{String(data.db_path)}</code> · {fmtBytes(Number(data.db_bytes))}</span>],
    ['People', `${counts.users ?? 0} accounts on this box`],
  ]
  return (
    <div className="stack loose">
      <div className="set-about-hero">
        <img src="/favicon.svg" alt="" width={48} height={48} />
        <div>
          <h3>Pocket PR Review</h3>
          <p className="muted small">Review pull requests as a story, not an alphabetical list of files: a walkthrough puts the changes in the order to read them, with one sentence per file; see how the change was built; keep track of what you looked at; send your review to GitHub or your comments to a coding agent. One binary, one SQLite file, one volume.</p>
        </div>
      </div>
      <div className="set-stats">
        {tiles.map(([label, n, icon]) => (
          <div key={label} className="set-stat"><Icon name={icon} size={16} /><span className="set-stat-n tnum">{(n ?? 0).toLocaleString()}</span><span className="set-stat-l">{label}</span></div>
        ))}
      </div>
      <Section title="This server">
        <dl className="set-dl">
          {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      </Section>
      <div className="row wrap">
        <button type="button" className="btn" onClick={() => setKeys(true)}><Icon name="keyboard" size={15} />Keyboard shortcuts</button>
        <Link className="btn" to="/reviews"><Icon name="message" size={15} />Reviews you sent</Link>
        <a className="btn" href="https://github.com/abjelosevic88/pocket-homelab-pr-review" target="_blank" rel="noreferrer"><Icon name="external" size={15} />Project on GitHub</a>
      </div>
      <p className="muted small">Open source (MIT). Part of the Pocket apps: Pocket Core connects them — Pocket AI, Projects, Day and more.</p>
      {keys && <ShortcutsSheet onClose={() => setKeys(false)} />}
    </div>
  )
}
