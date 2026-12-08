const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const same = (a, b) => (deck.platform === 'win32' ? a?.toLowerCase() === b?.toLowerCase() : a === b);
const ago = ms => {
  if (!ms) return '';
  const s = (Date.now() - ms) / 1000;
  for (const [u, d] of [['y', 31536000], ['mo', 2592000], ['w', 604800], ['d', 86400], ['h', 3600], ['m', 60]]) if (s >= d) return `${Math.floor(s / d)}${u} ago`;
  return 'just now';
};
const hue = str => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const avatar = (p, cls = '') => `<span class="avatar ${cls}" style="--h:${hue(p.name)}">${esc((p.name[0] || '?').toUpperCase())}</span>`;
const ICON = {
  branch: '<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 8v8M18 10a6 6 0 0 1-6 6H8"/></svg>',
  graph: '<svg viewBox="0 0 24 24"><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M7 6h10M6 8l5 8.3M18 8l-5 8.3"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M5 18.5V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8z"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  term: '<svg viewBox="0 0 24 24"><path d="m5 8 4 4-4 4M12 16h7"/></svg>',
};

let projects = [];
let recent = [];
let view = { type: 'home' };
let projectTab = 'sessions';
const terms = new Map(); // id -> { term, fit, el, title, cwd, exited }

function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.hidden = true), 4000);
}
const errText = err => String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const projectOf = cwd => projects.find(p => same(p.path, cwd));
const nameOf = cwd => projectOf(cwd)?.name || cwd?.split(/[\\/]/).filter(Boolean).pop() || 'Session';

// ---------- data ----------
async function load() {
  [projects, recent] = await Promise.all([deck.projects(), deck.recent()]);
  renderSidebar(); renderHome();
  if (view.type === 'project' && !projectOf(view.path)) show({ type: 'home' });
}

// ---------- profiles ----------
let activeProfile = null;
// a <webview>'s partition can't change once loaded, so each profile gets its own element (and its own claude.ai sign-in)
function openChat() {
  const part = `persist:claude-${activeProfile || 'default'}`;
  if ($('chat').firstChild?.getAttribute('partition') === part) return;
  $('chat').innerHTML = `<webview src="https://claude.ai/" partition="${esc(part)}"></webview>`;
  claudeChats = []; claudePath = '';
  const wv = webview();
  wv.addEventListener('dom-ready', () => { wv.insertCSS(HIDE_CLAUDE_SIDEBAR); readChats(); });
  wv.addEventListener('did-navigate-in-page', readChats);
}
// claude.ai's own sidebar is hidden, and its recent chats are listed in Inarch's sidebar instead.
// shortcut: relies on claude.ai's page structure (aside "Sidebar", data-testid sidebar-recents); if they change it, their sidebar shows again and ours lists nothing
const HIDE_CLAUDE_SIDEBAR = 'aside[aria-label="Sidebar"]{display:none!important}';
const RECENTS = '[data-testid="sidebar-recents"] a[href^="/chat/"]';
const CHAT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let claudeChats = [], claudePath = '', chatPoll = null;
const webview = () => $('chat').querySelector('webview');
async function readChats() {
  const wv = webview();
  if (!wv || view.type !== 'chat') return;
  let r;
  try { r = await wv.executeJavaScript(`({ path: location.pathname, chats: [...document.querySelectorAll('${RECENTS}')].map(a => ({ id: a.getAttribute('href').slice(6), title: a.textContent.trim() })) })`); }
  catch { return; } // still loading
  const chats = (Array.isArray(r?.chats) ? r.chats : []).filter(c => CHAT_ID.test(c.id)).map(c => ({ id: c.id, title: String(c.title).slice(0, 200) || 'Untitled' })).slice(0, 200);
  if (JSON.stringify([chats, r.path]) === JSON.stringify([claudeChats, claudePath])) return;
  claudeChats = chats; claudePath = String(r.path);
  renderChatSide();
}
// in-page navigation through claude.ai's own (hidden) links, so the page doesn't reload
function goClaude(where) {
  const wv = webview();
  if (!wv) return;
  if (where === 'new') wv.executeJavaScript(`(document.querySelector('a[href="/new"]') || { click() { location.assign('/new'); } }).click()`);
  else if (where === 'all') wv.loadURL('https://claude.ai/recents');
  else if (CHAT_ID.test(where)) wv.executeJavaScript(`document.querySelector('${RECENTS}[href="/chat/${where}"]')?.click()`);
  setTimeout(readChats, 400);
}
$('modeChat').onclick = () => show({ type: 'chat' });
$('modeCode').onclick = () => show({ type: 'home' });
async function loadProfiles() {
  const { active, names } = await deck.profiles();
  activeProfile = active;
  $('profileRename').hidden = $('profileRemove').hidden = !active;
  if (view.type === 'chat') openChat();
  $('profileSel').innerHTML = ['', ...names].map(n => `<option value="${esc(n)}"${n === (active || '') ? ' selected' : ''}>${n ? esc(n) : 'Me (main)'}</option>`).join('');
}
async function switchProfile(fn) {
  try { await fn(); } catch (err) { return toast(errText(err)); }
  await loadProfiles(); load(); loadUsage();
}
$('profileSel').onchange = e => switchProfile(() => deck.setProfile(e.target.value));
let profileAction = 'add';
$('profileRename').onclick = () => { profileAction = 'rename'; $('profileNew').value = activeProfile; $('profileAdd').click(); $('profileNew').select(); };
$('profileRemove').onclick = () => confirm(`Remove ${activeProfile}? Their saved Claude conversations and settings in Projects will be deleted. This can't be undone.`) && switchProfile(() => deck.removeProfile());
$('profileGithub').onclick = async () => {
  const { githubFolder, githubOwner } = await deck.person();
  $('personTitle').textContent = `GitHub for ${activeProfile || 'Me (main)'}`;
  $('personFolder').textContent = githubFolder || 'None yet';
  $('personOwner').value = githubOwner;
  $('personErr').textContent = '';
  $('personOwnRow').hidden = !activeProfile;
  await showOwnGithub();
  $('personDialog').showModal();
};
async function showOwnGithub() {
  const { own, login } = activeProfile ? await deck.personGithub() : { own: false };
  $('personOwn').checked = own;
  $('personLoginRow').hidden = !own;
  $('personLogin').textContent = login ? `Signed in as ${login}` : 'Not signed in yet';
  $('personSignIn').textContent = login ? 'Switch account…' : 'Sign in…';
}
$('personOwn').onchange = async e => {
  try { await deck.setOwnGithub(e.target.checked); } catch (err) { $('personErr').textContent = errText(err); }
  await showOwnGithub();
};
// gh's browser sign-in runs in a terminal tab; reopen this dialog afterwards to see the account
$('personSignIn').onclick = async () => {
  $('personDialog').close();
  const { githubFolder } = await deck.person();
  openTerm({ cwd: githubFolder, kind: 'gh-login', title: 'GitHub sign-in' });
};
$('personPick').onclick = async () => {
  try { const dir = await deck.pickGithubFolder(); if (dir) $('personFolder').textContent = dir; $('personErr').textContent = ''; }
  catch (err) { $('personErr').textContent = errText(err); }
};
$('personCancel').onclick = () => $('personDialog').close();
$('personSave').onclick = async () => {
  try { await deck.setGithubOwner($('personOwner').value); } catch (err) { return ($('personErr').textContent = errText(err)); }
  $('personDialog').close();
  await load(); checkGithub();
};
$('profileAdd').onclick = () => { $('profileNew').hidden = false; $('profileSel').hidden = true; $('profileNew').focus(); };
$('profileNew').onkeydown = e => {
  if (e.key !== 'Escape' && e.key !== 'Enter') return;
  const name = e.target.value; e.target.value = ''; e.target.hidden = true; $('profileSel').hidden = false;
  const act = profileAction; profileAction = 'add';
  if (e.key === 'Enter') switchProfile(() => act === 'rename' ? deck.renameProfile(name) : deck.addProfile(name));
};

// ---------- views ----------
function show(v) {
  closeFind();
  view = v;
  $('home').hidden = v.type !== 'home';
  $('project').hidden = v.type !== 'project';
  $('terms').hidden = v.type !== 'term';
  $('chat').hidden = v.type !== 'chat';
  $('modeCode').classList.toggle('active', v.type !== 'chat'); $('modeChat').classList.toggle('active', v.type === 'chat');
  if (v.type === 'chat') openChat();
  // the chat list changes as you chat, so it's read again every few seconds while Chat is showing
  clearInterval(chatPoll); chatPoll = v.type === 'chat' ? setInterval(readChats, 4000) : null;
  $('sidebar').classList.toggle('chat-mode', v.type === 'chat');
  if (v.type === 'chat') { renderChatSide(); readChats(); }
  for (const [id, t] of terms) t.el.hidden = !(v.type === 'term' && v.id === id);
  if (v.type === 'project') renderProject();
  if (v.type === 'term') { const t = terms.get(v.id); requestAnimationFrame(() => { if (t.term) { t.fit.fit(); t.term.focus(); } else t.input?.focus(); }); }
  renderTabs(); renderSidebar();
  // only on view change, so title updates don't undo a manual scroll
  $('tabs').querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function renderTabs() {
  let html = `<button class="tab home ${view.type !== 'term' && view.type !== 'chat' ? 'active' : ''}" data-home title="Home">${ICON.home}</button>`;
  for (const [id, t] of terms) {
    paintHead(t);
    html += `<div class="tab ${view.type === 'term' && view.id === id ? 'active' : ''} ${t.exited ? 'exited' : ''} ${t.status ? `s-${t.status}` : ''}" data-term="${id}" title="${esc(t.title)}&#10;${esc(t.cwd)}">
      <span class="dot"></span><span class="t">${esc(t.title)}</span>
      <button class="x" data-close="${id}" aria-label="Close tab">${ICON.x}</button></div>`;
  }
  $('tabs').innerHTML = html;
}

// Chat mode has its own sidebar, listing claude.ai's chats
function renderChatSide() {
  const q = $('chatSearch').value.toLowerCase();
  const list = claudeChats.filter(c => c.title.toLowerCase().includes(q));
  $('chatList').innerHTML = list.map(c => `
      <button class="item ${claudePath === `/chat/${c.id}` ? 'active' : ''}" data-claude-chat="${esc(c.id)}" title="${esc(c.title)}">
        <span class="avatar chat-ico">${ICON.chat}</span><span class="meta"><b>${esc(c.title)}</b></span>
      </button>`).join('') ||
      `<div class="empty">${claudePath.startsWith('/login') || !claudePath ? 'Sign in on the right to see your chats.' : q ? 'No matches' : 'No chats yet'}</div>`;
  if (claudeChats.length) $('chatList').insertAdjacentHTML('beforeend', '<button class="item all-chats" data-claude-chat="all"><span class="meta"><small>All chats…</small></span></button>');
}
function renderSidebar() {
  const q = $('search').value.toLowerCase();
  const running = new Set([...terms.values()].filter(t => !t.exited).map(t => (deck.platform === 'win32' ? t.cwd.toLowerCase() : t.cwd)));
  const list = projects.filter(p => (p.name + ' ' + p.path).toLowerCase().includes(q));
  $('list').innerHTML = list.map(p => `
    <button class="item ${view.type === 'project' && same(view.path, p.path) ? 'active' : ''}" data-project="${esc(p.path)}" title="${esc(p.path)}">
      ${avatar(p)}
      <span class="meta"><b>${esc(p.name)}</b><small>${p.sessions ? `${p.sessions} session${p.sessions > 1 ? 's' : ''}` : p.git ? 'git repo' : 'folder'}${p.lastActive ? ' · ' + ago(p.lastActive) : ''}</small></span>
      ${running.has(deck.platform === 'win32' ? p.path.toLowerCase() : p.path) ? '<span class="live" title="Running"></span>' : ''}
    </button>`).join('') || `<div class="empty">${projects.length ? 'No matches' : 'No projects yet'}</div>`;
}

function renderHome() {
  const sel = $('homeProject');
  const prev = sel.value;
  sel.innerHTML = projects.map(p => `<option value="${esc(p.path)}">${esc(p.name)}</option>`).join('');
  if (prev && projectOf(prev)) sel.value = prev;

  $('recent').innerHTML = recent.map(s => `
    <button class="row" data-resume="${esc(s.id)}" data-cwd="${esc(s.cwd || '')}">
      ${ICON.chat}<span class="title">${esc(s.title)}</span>
      <span class="where">${esc(nameOf(s.cwd))}</span><span class="resume">Resume →</span><span class="when">${ago(s.mtime)}</span>
    </button>`).join('') || '<div class="empty">No Claude sessions yet. Start one above.</div>';

  $('cards').innerHTML = projects.map(p => `
    <button class="card" data-project="${esc(p.path)}">
      <div class="top">${avatar(p)}<b>${esc(p.name)}</b></div>
      <div class="path" title="${esc(p.path)}">${esc(p.path)}</div>
      <div class="badges">
        ${p.sessions ? `<span class="badge">${ICON.chat}${p.sessions}</span>` : ''}
        ${p.branch ? `<span class="badge">${ICON.branch}${esc(p.branch)}</span>` : ''}
        ${p.hasGraph ? `<span class="badge">${ICON.graph}graph</span>` : ''}
        <span class="badge">${ago(p.lastActive) || 'new'}</span>
      </div>
    </button>`).join('') || '<div class="empty">No projects found. Use <code>Add a folder</code> to pick one.</div>';
}

async function renderProject() {
  const p = projectOf(view.path);
  if (!p) return;
  $('pAvatar').outerHTML = avatar(p, 'big').replace('<span', '<span id="pAvatar"');
  $('pName').textContent = p.name;
  $('pPath').textContent = p.path;
  $('pChips').innerHTML = [
    p.branch && `<span class="chip">${ICON.branch}<b>${esc(p.branch)}</b></span>`,
    `<span class="chip">${ICON.chat}<b>${p.sessions}</b> sessions</span>`,
    p.hasGraph && `<span class="chip">${ICON.graph}graphify</span>`,
    p.lastActive && `<span class="chip">Active ${ago(p.lastActive)}</span>`,
  ].filter(Boolean).join('');
  $('unpinBtn').hidden = !p.pinned;

  const tabs = [['sessions', 'Sessions'], p.hasGraph && ['graph', 'Graph'], p.hasReport && ['report', 'Report']].filter(Boolean);
  if (!tabs.some(([k]) => k === projectTab)) projectTab = 'sessions';
  $('pTabs').innerHTML = tabs.map(([k, l]) => `<button role="tab" data-ptab="${k}" aria-selected="${k === projectTab}">${l}</button>`).join('');

  const body = $('pBody');
  if (projectTab === 'graph') {
    body.innerHTML = `<iframe class="graph-frame" src="${esc(p.graphUrl)}" title="Knowledge graph"></iframe>`;
  } else if (projectTab === 'report') {
    const md = await deck.report(p.path);
    // GRAPH_REPORT.md is generated locally by graphify, not fetched from the web
    body.innerHTML = `<article class="doc">${md ? marked.parse(md) : 'Report not found.'}</article>`;
  } else {
    body.innerHTML = '<div class="empty">Loading sessions…</div>';
    const list = p.claudeDir ? await deck.sessions(p.claudeDir) : [];
    if (view.type !== 'project' || !same(view.path, p.path) || projectTab !== 'sessions') return;
    body.innerHTML = list.length ? `<div class="rows">${list.map(s => `
      <button class="row" data-resume="${esc(s.id)}" data-cwd="${esc(p.path)}">
        ${ICON.chat}<span class="title">${esc(s.title)}</span><span class="resume">Resume →</span><span class="when">${ago(s.mtime)}</span>
      </button>`).join('')}</div>` : '<div class="empty">No Claude sessions in this folder yet.</div>';
  }
}

// ---------- terminals ----------
// Warm palettes to match styles.css; Claude Code picks its own colours too, so set its /theme to match.
const TERM_THEMES = {
  dark: {
    background: '#161412', foreground: '#e9e2d9', cursor: '#f2b89e', cursorAccent: '#161412',
    selectionBackground: 'rgba(242,184,158,0.25)', selectionInactiveBackground: 'rgba(217,119,87,0.55)', // inactive = find bar has focus, so this marks the current match
    black: '#2a2622', red: '#e07a6f', green: '#7fb38a', yellow: '#e0a458', blue: '#6fa8dc', magenta: '#c49bd6', cyan: '#6cc4c0', white: '#d9d1c7',
    brightBlack: '#8f867c', brightRed: '#f0a097', brightGreen: '#a3cdab', brightYellow: '#ecc07f', brightBlue: '#96c0e8', brightMagenta: '#d8b8e6', brightCyan: '#93d8d4', brightWhite: '#f4efe9',
  },
  dataslate: {
    background: '#0b0f0a', foreground: '#b6f0a0', cursor: '#e8cf86', cursorAccent: '#0b0f0a',
    selectionBackground: 'rgba(143,224,122,0.22)', selectionInactiveBackground: 'rgba(201,162,74,0.55)',
    black: '#1d2b1b', red: '#ff6a55', green: '#8fe07a', yellow: '#e8cf86', blue: '#7fc4c9', magenta: '#d39ad6', cyan: '#8fe0c9', white: '#a6dc90',
    brightBlack: '#79ad68', brightRed: '#ff9282', brightGreen: '#b6f0a0', brightYellow: '#f2dfa6', brightBlue: '#a6dde0', brightMagenta: '#e4bde6', brightCyan: '#b4f0e0', brightWhite: '#d9fbc8',
  },
  light: {
    background: '#f8f2e9', foreground: '#2b2520', cursor: '#c2613f', cursorAccent: '#f8f2e9',
    selectionBackground: 'rgba(194,97,63,0.22)', selectionInactiveBackground: 'rgba(194,97,63,0.45)',
    black: '#1a1612', red: '#b4463a', green: '#3f7a4e', yellow: '#8a5a12', blue: '#2f6497', magenta: '#7d4a96', cyan: '#2a7a76', white: '#5f574e',
    brightBlack: '#6f665c', brightRed: '#9a3a2f', brightGreen: '#2f6b3e', brightYellow: '#74490a', brightBlue: '#24527d', brightMagenta: '#643a7a', brightCyan: '#1f6461', brightWhite: '#1a1612',
  },
};
const isLight = () => document.documentElement.dataset.theme === 'light';
const isSlate = () => document.documentElement.dataset.skin === 'dataslate';
const look = () => (isSlate() ? 'dataslate' : isLight() ? 'light' : 'dark');
const termTheme = () => TERM_THEMES[look()];
// window background, title bar and its button colour for each look
const WINDOW = { dark: ['#161412', '#1b1816', '#bdb4aa'], light: ['#f8f2e9', '#f3e9dc', '#5c544b'], dataslate: ['#0b0f0a', '#0f150e', '#a6dc90'] };
const monoFont = () => getComputedStyle(document.documentElement).getPropertyValue('--mono').trim();
const TERM_FONT_SIZE = 13.5;
// xterm measures its cells once from the font it is given, so the font must be loaded before a terminal uses it
const monoReady = () => document.fonts.load(`${TERM_FONT_SIZE}px ${monoFont()}`).catch(() => {});

async function openTerm({ cwd, kind = 'claude', args = [], title, replace }) {
  if (!cwd) return toast('Pick a project first.');
  // a new Claude session gets an id we choose, so it can switch to the conversation view later
  let sessionId = args[0] === '--resume' ? args[1] : null;
  if (kind === 'claude' && !sessionId && !args.some(a => a === '--continue' || a === '/login')) {
    sessionId = crypto.randomUUID();
    args = ['--session-id', sessionId, ...args];
  }
  const el = document.createElement('div');
  el.className = 'term';
  const body = document.createElement('div');
  body.className = 'term-body';
  const t = { type: 'term', el, cwd, sessionId, exited: false, title: title || (kind === 'shell' ? `Shell · ${nameOf(cwd)}` : nameOf(cwd)) };
  if (kind === 'claude') el.append(t.head = sessionHead(t));
  el.append(body);
  $('terms').appendChild(el);
  $('terms').hidden = false;
  await monoReady();
  const term = new Terminal({
    theme: termTheme(), fontFamily: monoFont(), fontSize: TERM_FONT_SIZE,
    lineHeight: 1.25, cursorBlink: true, cursorStyle: 'bar', allowProposedApi: true, scrollback: 10000, macOptionIsMeta: true,
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new WebLinksAddon.WebLinksAddon());
  const search = new SearchAddon.SearchAddon();
  term.loadAddon(search);
  term.open(body);
  fit.fit();

  let id;
  try {
    id = await deck.spawn({ cwd, kind, args, cols: term.cols, rows: term.rows });
  } catch (err) {
    term.dispose(); el.remove();
    show(view.type === 'term' && terms.has(view.id) ? view : { type: 'home' });
    return toast(errText(err));
  }
  Object.assign(t, { term, fit, search });
  el.dataset.id = id;
  register(id, t, replace);
  search.onDidChangeResults(({ resultIndex, resultCount }) => {
    if (activeTerm() === t) $('findCount').textContent = resultCount ? `${resultIndex + 1}/${resultCount}` : 'No results';
  });

  term.onData(d => (t.exited ? closeTerm(id) : deck.write(id, d)));
  term.onResize(({ cols, rows }) => deck.resize(id, cols, rows));
  term.onTitleChange(s => { if (s && !/claude\.exe|^[A-Z]:\\/i.test(s)) { t.title = s.slice(0, 60); renderTabs(); } });
    // Ctrl+Shift+C copies, Ctrl+V / Ctrl+Shift+V paste text like Windows Terminal
  term.attachCustomKeyEventHandler(e => {
    if (e.type !== 'keydown' || !e.ctrlKey) return true;
    const k = e.key.toLowerCase();
    if (e.shiftKey && k === 'c') { deck.writeClip(term.getSelection()); return false; }
    if (e.shiftKey && k === 'f') { openFind(); return false; }
    if (e.shiftKey && k === 'p') { togglePreview(); return false; }
    if ((e.shiftKey && (k === 't' || k === 'w')) || k === 'tab') return false; // app shortcuts, not for the pty
    if (k === 'v') { e.preventDefault(); deck.readClip().then(txt => txt && term.paste(txt)); return false; }
    return true;
  });
  // Claude Code runs in mouse mode and draws its own selection, sending the text as OSC 52 (ESC ] 52 ; c ; <base64>).
  // Write it to the clipboard like other terminals do, and keep it for the menu's Copy. Clipboard reads ("?") are refused.
  let appSel = '';
  term.parser.registerOscHandler(52, data => {
    const b64 = data.slice(data.indexOf(';') + 1);
    if (b64 === '?') return true;
    try { appSel = new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0))); } catch { return true; }
    if (appSel) deck.writeClip(appSel);
    return true;
  });
  // xterm clears the selection on any mousedown (and forwards it in mouse mode), so keep right-clicks for the menu;
  // a left click starts a new selection, so the app's last one is stale
  el.addEventListener('mousedown', e => { if (e.button === 2) e.stopPropagation(); else appSel = ''; }, true);
  el.addEventListener('contextmenu', async e => {
    e.preventDefault();
    const sel = term.getSelection() || appSel;
    const pick = await deck.clipMenu(!!sel);
    if (pick === 'copy') { await deck.writeClip(sel); term.clearSelection(); toast('Copied'); }
    if (pick === 'paste') { const txt = await deck.readClip(); if (txt) term.paste(txt); }
    term.focus();
  });
  new ResizeObserver(() => { if (!el.hidden) fit.fit(); }).observe(body);

  show({ type: 'term', id });
}

deck.onData((id, d) => terms.get(id)?.term.write(d));
deck.onExit((id, code) => {
  const t = terms.get(id);
  if (!t) return;
  t.exited = true;
  t.term.write(`\r\n\x1b[90m─── session ended${code ? ` (exit ${code})` : ''} · press any key to close ───\x1b[0m\r\n`);
  renderTabs(); renderSidebar();
});

function closeTerm(id) {
  const t = terms.get(id);
  if (!t) return;
  endSession(id, t);
  terms.delete(id);
  if (view.type === 'term' && view.id === id) {
    const last = [...terms.keys()].pop();
    show(last ? { type: 'term', id: last } : projectOf(t.cwd) ? { type: 'project', path: t.cwd } : { type: 'home' });
  } else renderTabs();
}

// ---------- sessions: shared by terminals and conversations ----------
// Put a new session where an old one was, so switching views keeps the tab in place
function register(id, t, replaceId) {
  const old = replaceId != null ? terms.get(replaceId) : null;
  if (!old) return terms.set(id, t);
  const entries = [...terms].map(([k, v]) => (k === replaceId ? [id, t] : [k, v]));
  terms.clear();
  for (const [k, v] of entries) terms.set(k, v);
  endSession(replaceId, old);
}
function endSession(id, t) {
  if (t.type === 'convo') { if (!t.exited) deck.chatClose(id); }
  else { if (!t.exited) deck.kill(id); t.term.dispose(); }
  t.el.remove();
}
const STATUS = { working: 'Working', needs: 'Needs you', done: 'Done' };
function sessionHead(t) {
  const head = document.createElement('div');
  head.className = 'sess-head';
  head.innerHTML = `<b class="sess-title"></b><span class="sess-where mono"></span><span class="sess-status"></span><span class="grow"></span>
    <div class="segmented" role="group" aria-label="View"><button data-view="convo">Conversation</button><button data-view="term">Terminal</button></div>`;
  deck.gitBranch(t.cwd).then(b => { t.branch = b; paintHead(t); });
  return head;
}
function paintHead(t) {
  if (!t.head) return;
  t.head.querySelector('.sess-title').textContent = t.title;
  t.head.querySelector('.sess-where').textContent = nameOf(t.cwd) + (t.branch ? ` · ${t.branch}` : '');
  const st = t.head.querySelector('.sess-status');
  st.textContent = t.exited ? 'Ended' : STATUS[t.status] || '';
  st.className = `sess-status ${t.exited ? '' : `s-${t.status}`}`;
  for (const b of t.head.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === t.type);
}
// The same Claude session, ended in one view and resumed in the other
async function switchView(id, to) {
  const t = terms.get(id);
  if (!t || t.type === to) return;
  if (!t.sessionId) return toast('This session can switch once Claude has answered.');
  if (t.type === 'convo' && (t.status === 'working' || t.status === 'needs')) return toast('Wait until Claude is done, or press Stop, then switch.');
  // end this one first, so two processes never write the same session
  if (!t.exited) { if (t.type === 'convo') deck.chatClose(id); else deck.kill(id); t.exited = true; }
  const opts = { cwd: t.cwd, title: t.title, replace: id };
  await (to === 'term' ? openTerm({ ...opts, args: ['--resume', t.sessionId] }) : openConvo({ ...opts, resume: t.sessionId }));
}

// ---------- conversation view ----------
// Model and tool text is untrusted (a web page can put words in it): everything is escaped, and markdown may not carry raw HTML
// and only web links stay links: they open in the browser (target=_blank goes to the window-open handler)
const md = new marked.Marked({ renderer: {
  html: ({ text }) => esc(text),
  link({ href, title, tokens }) {
    const text = this.parser.parseInline(tokens);
    return /^https?:\/\//i.test(href) ? `<a href="${esc(href)}" target="_blank" rel="noreferrer"${title ? ` title="${esc(title)}"` : ''}>${text}</a>` : text;
  },
} });
async function openConvo({ cwd, prompt = '', resume, cont, title, replace }) {
  if (!cwd) return toast('Pick a project first.');
  let id;
  // sessions start in the mode set under Settings > Permissions (Claude Code reads it from settings itself)
  const mode = await deck.permsGet().then(p => p.mode, () => 'default');
  try { id = await deck.chatStart({ cwd, prompt, resume, cont }); } catch (err) { return toast(errText(err)); }
  const el = document.createElement('div');
  el.className = 'term convo';
  el.dataset.id = id;
  const t = { type: 'convo', el, cwd, exited: false, sessionId: resume || null, status: prompt ? 'working' : '', cards: new Map(),
    title: title || (prompt ? prompt.slice(0, 40) : nameOf(cwd)) };
  el.append(t.head = sessionHead(t));
  // fewer Allow cards: the choice applies at once and to new conversations
  t.head.querySelector('.grow').insertAdjacentHTML('afterend', `<select class="sess-mode" aria-label="When Claude asks first" title="When Claude asks before acting">
    <option value="default">Ask first</option><option value="acceptEdits">Allow file edits</option><option value="auto">Auto: Claude checks each action</option></select>`);
  const pick = t.head.querySelector('.sess-mode');
  showMode(pick, mode);
  pick.onchange = async () => {
    try { await deck.chatMode(id, pick.value); }
    catch (err) { toast(errText(err)); pick.value = mode; }
  };
  el.insertAdjacentHTML('beforeend', `<div class="chat-scroll"><div class="chat-log" role="log" aria-label="Conversation"><div class="chat-history"></div><div class="chat-live"></div></div></div>
    <form class="composer slim chat-composer">
      <textarea rows="1" placeholder="Reply to Claude…" aria-label="Reply to Claude" spellcheck="true"></textarea>
      <div class="composer-row"><span class="kbd-hint">Enter to send · Shift+Enter for a new line · slash commands like /login work in the Terminal view</span>
        <button type="button" class="ghost-btn stop" hidden>Stop</button>
        <button class="send" aria-label="Send"><svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button></div>
    </form>`);
  t.scroll = el.querySelector('.chat-scroll');
  t.live = el.querySelector('.chat-live');
  t.input = el.querySelector('textarea');
  t.stop = el.querySelector('.stop');
  t.stop.onclick = () => deck.chatStop(id);
  wireComposer(el.querySelector('form'), text => {
    if (!text || t.exited) return false;
    addItem(t, { kind: 'user', text }, t.live, true);
    deck.chatSend(id, text);
    setStatus(t, 'working');
  });
  $('terms').appendChild(el);
  register(id, t, replace);
  if (resume) deck.chatHistory(resume).then(items => { for (const it of items) addItem(t, it, el.querySelector('.chat-history'), true); toBottom(t, true); });
  if (prompt) addItem(t, { kind: 'user', text: prompt }, t.live, true);
  setStatus(t, t.status);
  show({ type: 'term', id });
}
function setStatus(t, status) {
  t.status = status;
  if (t.stop) t.stop.hidden = t.exited || !(status === 'working' || status === 'needs');
  renderTabs();
}
const nearBottom = t => t.scroll.scrollHeight - t.scroll.scrollTop - t.scroll.clientHeight < 80;
const toBottom = (t, force) => { if (force || t.stick) t.scroll.scrollTop = t.scroll.scrollHeight; };
const diffLines = (text, cls, sign) => {
  const lines = String(text).split('\n');
  return lines.slice(0, 12).map(l => `<div class="${cls}">${sign} ${esc(l)}</div>`).join('') + (lines.length > 12 ? `<div class="dim">  … ${lines.length - 12} more lines</div>` : '');
};
// mine: shown because the person typed it here or it is from the saved history; live echoes of their own messages are skipped
function addItem(t, it, into = t.live, mine = false) {
  t.stick = nearBottom(t);
  const add = html => into.insertAdjacentHTML('beforeend', html);
  switch (it.kind) {
    case 'init': t.sessionId = it.sessionId; break;
    case 'user': if (mine) add(`<div class="msg-user">${esc(it.text)}</div>`); break;
    case 'text': add(`<div class="msg-claude doc-lite">${md.parse(it.text)}</div>`); break;
    case 'tool': {
      const diff = it.removed != null ? `<div class="diff mono">${diffLines(it.removed, 'del', '−')}${diffLines(it.added, 'add', '+')}</div>` : '';
      add(`<div class="tool"><div class="tool-head"><span class="tool-state" aria-hidden="true"></span><span class="dim">${esc(it.label)}</span>
        <b class="mono">${esc(it.detail || '')}</b>${it.note ? `<span class="dim">${esc(it.note)}</span>` : ''}<span class="grow"></span><span class="tool-out"></span></div>${diff}</div>`);
      t.cards.set(it.id, { el: into.lastElementChild, name: it.name });
      break;
    }
    case 'result': {
      const c = t.cards.get(it.id);
      if (!c) break;
      c.el.classList.add(it.error ? 'err' : 'ok');
      const first = it.text.split('\n').find(l => l.trim()) || '';
      c.el.querySelector('.tool-out').textContent = it.error ? first.slice(0, 120) : c.name === 'Bash' ? first.slice(0, 120) : '';
      if (it.text.trim() && !['Read', 'Edit', 'Write', 'MultiEdit'].includes(c.name)) {
        c.el.insertAdjacentHTML('beforeend', `<details><summary>Output</summary><pre class="mono">${esc(it.text)}</pre></details>`);
      }
      break;
    }
    case 'done':
      if (it.error && it.text) add(`<div class="msg-error">${esc(it.text)}</div>`);
      setStatus(t, it.error ? '' : 'done');
      break;
    case 'error': add(`<div class="msg-error">${esc(it.text)}</div>`); break;
  }
  toBottom(t);
}
deck.onChatItems((id, items) => { const t = terms.get(id); if (t?.type === 'convo') for (const it of items) addItem(t, it); });
deck.onChatAsk((id, ask, s, tool) => {
  const t = terms.get(id);
  if (!t) return;
  t.stick = nearBottom(t);
  t.live.insertAdjacentHTML('beforeend', `<div class="ask" data-ask="${Number(ask)}"><span class="ask-label">Needs you</span>
    <div>Claude wants to: <span class="dim">${esc(s.label)}</span> <code>${esc(s.detail || tool)}</code></div>
    <div class="ask-actions"><button class="primary-btn" data-answer="allow">Allow</button><button class="ghost-btn" data-answer="always">Always allow</button><button class="ghost-btn" data-answer="deny">Deny</button></div></div>`);
  toBottom(t);
  setStatus(t, 'needs');
  if (view.type !== 'term' || view.id !== id) toast(`${t.title} needs you`);
});
function answer(id, card, choice) {
  const t = terms.get(id);
  if (!t || !card) return;
  deck.chatAnswer(id, Number(card.dataset.ask), choice);
  card.querySelector('.ask-actions').outerHTML = `<div class="dim">${choice === 'deny' ? 'Denied' : choice === 'always' ? 'Always allowed' : 'Allowed'}</div>`;
  card.classList.add('answered');
  if (!t.live.querySelector('.ask:not(.answered)')) setStatus(t, 'working');
  t.input.focus();
}
// Claude's multiple-choice questions: one group per question, radio or checkboxes, and an Other box
deck.onChatQuestion((id, ask, questions) => {
  const t = terms.get(id);
  if (!t) return;
  t.stick = nearBottom(t);
  const groups = questions.map((q, i) => {
    const type = q.multiSelect ? 'checkbox' : 'radio', name = `q${Number(ask)}-${i}`;
    const opts = q.options.map(o => `<label class="choice"><input type="${type}" name="${name}" value="${esc(o.label)}"><span><b>${esc(o.label)}</b>${o.description ? `<small>${esc(o.description)}</small>` : ''}</span></label>`).join('');
    return `<fieldset data-q="${i}"><legend>${q.header ? `<span class="q-chip">${esc(q.header)}</span>` : ''}${esc(q.question)}</legend>${opts}
      <label class="choice other"><input type="${type}" name="${name}" value=""><span><b>Other</b><input type="text" class="other-text" placeholder="Type your own answer" aria-label="Other answer"></span></label></fieldset>`;
  }).join('');
  t.live.insertAdjacentHTML('beforeend', `<form class="ask ask-q" data-ask="${Number(ask)}"><span class="ask-label">Claude has ${questions.length > 1 ? 'some questions' : 'a question'}</span>${groups}
    <div class="ask-actions"><button class="primary-btn">Send answers</button><button type="button" class="ghost-btn" data-skip>Skip</button></div></form>`);
  const form = t.live.lastElementChild;
  // typing in Other picks it
  form.addEventListener('input', e => { if (e.target.classList.contains('other-text') && e.target.value.trim()) e.target.closest('.choice').querySelector('input').checked = true; });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const answers = {};
    questions.forEach((q, i) => {
      const picked = [...form.querySelectorAll(`fieldset[data-q="${i}"] .choice`)].filter(c => c.querySelector('input').checked)
        .map(c => (c.classList.contains('other') ? c.querySelector('.other-text').value.trim() : c.querySelector('input').value)).filter(Boolean);
      if (picked.length) answers[q.question] = picked.join(', ');
    });
    if (!Object.keys(answers).length) return toast('Pick an answer, or press Skip.');
    finishQuestion(id, form, answers);
  });
  form.querySelector('[data-skip]').onclick = () => finishQuestion(id, form, null);
  toBottom(t);
  setStatus(t, 'needs');
  if (view.type !== 'term' || view.id !== id) toast(`${t.title} has a question for you`);
});
function finishQuestion(id, form, answers) {
  const t = terms.get(id);
  deck.chatReply(id, Number(form.dataset.ask), answers);
  form.querySelectorAll('input, button').forEach(x => (x.disabled = true));
  form.querySelector('.ask-actions').outerHTML = `<div class="dim">${answers ? esc(Object.values(answers).join(' · ')) : 'Skipped'}</div>`;
  form.classList.add('answered');
  if (t && !t.live.querySelector('.ask:not(.answered)')) setStatus(t, 'working');
  t?.input.focus();
}
deck.onChatUnask((id, ask) => {
  const card = terms.get(id)?.live.querySelector(`.ask[data-ask="${Number(ask)}"]`);
  if (card && !card.classList.contains('answered')) { card.querySelector('.ask-actions').outerHTML = '<div class="dim">Cancelled</div>'; card.classList.add('answered'); }
});
deck.onChatExit(id => {
  const t = terms.get(id);
  if (!t) return;
  t.exited = true;
  t.input.disabled = true;
  t.input.placeholder = 'This session has ended. Switch to Terminal or close the tab.';
  setStatus(t, '');
  renderSidebar();
});

// ---------- find ----------
// overview ruler colours must be #RRGGBB
const findOpts = () => (isSlate()
  ? { decorations: { matchBackground: '#273a24', matchOverviewRuler: '#79ad68', activeMatchBackground: '#c9a24a', activeMatchColorOverviewRuler: '#c9a24a' } }
  : isLight()
  ? { decorations: { matchBackground: '#e8dccb', matchOverviewRuler: '#6f665c', activeMatchBackground: '#c2613f', activeMatchColorOverviewRuler: '#c2613f' } }
  : { decorations: { matchBackground: '#4a3f36', matchOverviewRuler: '#8f867c', activeMatchBackground: '#d97757', activeMatchColorOverviewRuler: '#d97757' } });
const activeTerm = () => { const t = view.type === 'term' ? terms.get(view.id) : null; return t?.term ? t : null; };
function find(back, incremental = false) {
  const t = activeTerm(), q = $('findInput').value;
  if (!t) return;
  if (!q) { t.search.clearDecorations(); $('findCount').textContent = ''; return; }
  t.search[back ? 'findPrevious' : 'findNext'](q, { ...findOpts(), incremental });
}
function openFind() {
  if (!activeTerm()) return;
  $('find').hidden = false;
  $('findInput').select(); $('findInput').focus();
  if ($('findInput').value) find(false, true);
}
function closeFind() {
  if ($('find').hidden) return;
  $('find').hidden = true; $('findCount').textContent = '';
  activeTerm()?.search.clearDecorations();
}
$('findInput').oninput = () => find(false, true);
$('findInput').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); find(e.shiftKey); }
  if (e.key === 'Escape') { const t = activeTerm(); closeFind(); t?.term.focus(); }
});
$('find').onsubmit = e => e.preventDefault();
$('findPrev').onclick = () => find(true);
$('findNext').onclick = () => find(false);
$('findClose').onclick = () => { const t = activeTerm(); closeFind(); t?.term.focus(); };

// ---------- composer ----------
function wireComposer(form, submit) {
  const ta = form.querySelector('textarea');
  const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const prompt = ta.value.trim();
    if (submit(prompt) === false) return;
    ta.value = ''; grow();
  });
}
wireComposer($('homeComposer'), prompt => { openConvo({ cwd: $('homeProject').value, prompt }); });
wireComposer($('projectComposer'), prompt => { openConvo({ cwd: view.path, prompt }); });

// ---------- events ----------
document.addEventListener('click', async e => {
  const cc = e.target.closest('[data-claude-chat]');
  if (cc) return goClaude(cc.dataset.claudeChat);
  const el = e.target.closest('[data-close],[data-term],[data-home],[data-project],[data-resume],[data-ptab],[data-act],[data-quick],[data-view],[data-answer]');
  if (!el) return;
  const d = el.dataset;
  const sid = Number(el.closest('.term')?.dataset.id);
  if (d.view) return switchView(sid, d.view);
  if (d.answer) return answer(sid, el.closest('.ask'), d.answer);
  if (d.close) { e.stopPropagation(); return closeTerm(Number(d.close)); }
  if (d.term) return show({ type: 'term', id: Number(d.term) });
  if ('home' in d) return show({ type: 'home' });
  if (d.project) { projectTab = 'sessions'; return show({ type: 'project', path: d.project }); }
  if (d.resume) {
    const cwd = d.cwd || $('homeProject').value;
    const s = recent.find(r => r.id === d.resume);
    return openConvo({ cwd, resume: d.resume, title: s?.title?.slice(0, 40) || el.querySelector('.title')?.textContent.slice(0, 40) });
  }
  if (d.ptab) { projectTab = d.ptab; return renderProject(); }
  if (d.act) {
    const cwd = view.path;
    if (d.act === 'new') return openConvo({ cwd });
    if (d.act === 'continue') return openConvo({ cwd, cont: true });
    if (d.act === 'shell') return openTerm({ cwd, kind: 'shell' });
    if (d.act === 'open') return deck.openFolder(cwd);
    if (d.act === 'rea') {
      const target = await deck.pickTarget();
      if (target) openConvo({ cwd, prompt: `Use REA to reverse engineer ${target}: explain how it works and show the evidence.`, title: `REA · ${nameOf(target)}` });
      return;
    }
    if (d.act === 'unpin') { await deck.unpin(cwd); return load(); }
  }
  if (d.quick) {
    const cwd = $('homeProject').value;
    if (d.quick === 'continue') return openConvo({ cwd, cont: true });
    if (d.quick === 'shell') return openTerm({ cwd, kind: 'shell' });
    if (d.quick === 'folder') return addFolder();
    if (d.quick === 'rea') return openTerm({ cwd, kind: 'rea-setup', title: 'REA setup' });
  }
});

// ---------- usage ----------
const resetsIn = iso => {
  const ms = new Date(iso) - Date.now();
  if (!(ms > 0)) return 'now';
  if (ms < 86400000) { const m = Math.round(ms / 60000); return `in ${m >= 60 ? `${Math.floor(m / 60)}h ` : ''}${m % 60}m`; }
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
};
const meter = (label, w) => {
  if (!w) return '';
  // a cached reading from before the window reset is stale; the window starts again at 0
  const pct = new Date(w.resets_at) < Date.now() ? 0 : Math.round(w.utilization);
  return `<div class="meter" role="meter" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}">
    <div class="meter-top"><span>${label}</span><b>${pct}%</b></div>
    <div class="track"><div class="fill ${pct >= 90 ? 'hot' : ''}" style="width:${Math.min(100, pct)}%"></div></div>
    <small>Resets ${resetsIn(w.resets_at)}</small></div>`;
};
// the last good reading survives restarts, so an expired login or offline start still shows numbers
const cachedUsage = () => { try { return JSON.parse(localStorage.usage); } catch { return null; } };
const renderUsage = u => ($('usage').innerHTML = meter('Session (5h)', u.session) + meter('Week', u.week) +
  (u.error ? `<small class="dim">${esc(u.error)}${u.at ? ` Showing figures from ${ago(u.at)}.` : ''}</small>` : ''));
let signedOut = false;
async function loadUsage() {
  const u = await deck.usage();
  if ((signedOut = !!u.signedOut)) return ($('usage').innerHTML = '<button class="ghost-btn" id="loginBtn">Log in to Claude</button>');
  if (!u.error) try { localStorage.usage = JSON.stringify({ ...u, at: Date.now() }); } catch { /* storage unavailable */ }
  renderUsage(u.error ? { ...cachedUsage(), error: u.error } : u);
}
setInterval(loadUsage, 5 * 60000);
// /login finishes in the browser, so re-check when the user comes back to Deck
addEventListener('focus', () => signedOut && loadUsage());
$('usage').onclick = e => e.target.id === 'loginBtn' && openTerm({ cwd: $('homeProject').value, args: ['/login'], title: 'Log in' });

// ---------- preview ----------
let previewFiles = []; // newest first: { file, cwd }
let previewFile = null;
async function renderPreview() {
  if ($('preview').hidden) return;
  const pick = $('previewPick');
  pick.innerHTML = previewFiles.map(f => `<option value="${esc(f.file)}">${esc(f.file.slice(f.cwd.length + 1))} · ${esc(nameOf(f.cwd))}</option>`).join('');
  pick.hidden = !previewFiles.length;
  const body = $('previewBody');
  if (!previewFile) return (body.innerHTML = '<div class="empty">HTML pages and images your sessions create show up here.</div>');
  pick.value = previewFile;
  const url = await deck.previewRead(previewFile); // HTML pages come back as a screenshot data URL
  const src = esc(url?.startsWith('data:') ? url : `${url}?t=${Date.now()}`); // same URL after an edit would show the cached copy
  if (!url) body.innerHTML = '<div class="empty">This file is gone.</div>';
  else body.innerHTML = `<img src="${src}" alt="">`;
}
function togglePreview(open = $('preview').hidden) {
  $('preview').hidden = !open;
  $('previewBtn').setAttribute('aria-pressed', open);
  if (open) $('previewBtn').classList.remove('fresh');
  try { localStorage.preview = open ? '1' : ''; } catch { /* storage unavailable */ }
  renderPreview();
}
deck.onPreviewFile((file, cwd) => {
  previewFiles = [{ file, cwd }, ...previewFiles.filter(f => f.file !== file)].slice(0, 30);
  previewFile = file;
  if ($('preview').hidden) $('previewBtn').classList.add('fresh');
  // one save fires several watch events
  clearTimeout(renderPreview.timer); renderPreview.timer = setTimeout(renderPreview, 250);
});
$('previewPick').onchange = e => { previewFile = e.target.value; renderPreview(); };
$('previewBtn').onclick = () => togglePreview();
$('previewClose').onclick = () => togglePreview(false);
try { togglePreview(localStorage.preview === '1'); } catch { togglePreview(false); }

// ---------- look: theme, font, sidebar ----------
const store = (k, v) => { try { localStorage[k] = v; } catch { /* storage unavailable */ } };
const stored = k => { try { return localStorage[k] || ''; } catch { return ''; } };
function setTheme(theme) {
  const light = theme === 'light';
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  $('themeDark').setAttribute('aria-pressed', !light);
  $('themeLight').setAttribute('aria-pressed', light);
  store('theme', light ? 'light' : 'dark');
  applyLook();
}
async function setFont(font) {
  if (!['poodle', 'editorial', 'mechanicus'].includes(font)) font = 'poodle';
  document.documentElement.dataset.font = font;
  $('fontSel').value = font;
  store('font', font);
  await refreshTermFont();
}
function setSkin(skin) {
  if (skin !== 'dataslate') skin = 'inarch';
  document.documentElement.dataset.skin = skin;
  $('skinSel').value = skin;
  $('modeRow').hidden = $('fontRow').hidden = skin === 'dataslate'; // Dataslate has its own colours and fonts
  store('skin', skin);
  applyLook();
  refreshTermFont();
}
function applyLook() {
  for (const t of terms.values()) if (t.term) t.term.options.theme = termTheme();
  const [bg, chrome, symbol] = WINDOW[look()];
  deck.setTheme({ bg, chrome, symbol });
}
async function refreshTermFont() {
  await monoReady();
  for (const t of terms.values()) if (t.term) { t.term.options.fontFamily = monoFont(); if (!t.el.hidden) t.fit.fit(); }
}
function setSidebar(open) {
  document.body.classList.toggle('side-collapsed', !open);
  const label = open ? 'Collapse sidebar' : 'Expand sidebar';
  $('sideBtn').title = label; $('sideBtn').setAttribute('aria-label', label);
  $('sideBtn').setAttribute('aria-expanded', open);
  store('sidebar', open ? '' : 'collapsed');
}
$('themeDark').onclick = () => setTheme('dark');
$('themeLight').onclick = () => setTheme('light');
$('settingsBtn').onclick = () => $('settingsDialog').showModal();
$('settingsClose').onclick = () => $('settingsDialog').close();
$('fontSel').onchange = e => setFont(e.target.value);
$('skinSel').onchange = e => setSkin(e.target.value);
$('sideBtn').onclick = () => setSidebar(document.body.classList.contains('side-collapsed'));
setSkin(stored('skin'));
setTheme(stored('theme'));
setFont(stored('font'));
setSidebar(stored('sidebar') !== 'collapsed');

// ---------- updates ----------
const updateLabel = s => ($('updateBtn').querySelector('span').textContent = s);
function updateProgress(step, pct) {
  $('updateBox').hidden = pct == null;
  $('updateStep').textContent = step;
  $('updatePct').textContent = `${pct}%`;
  $('updateProgress').setAttribute('aria-valuenow', pct ?? 0);
  $('updateProgress').firstElementChild.style.width = `${pct ?? 0}%`;
}
deck.onUpdateStep((s, pct) => { updateLabel('Updating…'); updateProgress(s, pct); });
// quiet (startup): only speak up when an update exists, no "up to date" or error toasts
async function checkUpdates(quiet) {
  const btn = $('updateBtn');
  if (btn.disabled) return;
  btn.disabled = true; updateLabel('Checking…');
  try {
    const { available, version } = await deck.updateCheck();
    if (!available) return quiet || toast('Inarch is up to date.');
    const open = [...terms.values()].filter(t => !t.exited).length;
    if (!confirm(`Version ${version} is available. Update and restart Inarch?${open ? `\n\nThis closes ${open} open terminal tab${open > 1 ? 's' : ''}.` : ''}`)) return;
    await deck.updateInstall();
  } catch (err) {
    if (!quiet) toast(errText(err));
  } finally { btn.disabled = false; updateLabel('Check for updates'); updateProgress('', null); }
}
$('updateBtn').onclick = () => checkUpdates(false);

// ---------- new GitHub repos ----------
const ghRow = (kind, key, name, detail) => `
    <label class="gh-row"><input type="checkbox" value="${esc(key)}" data-kind="${kind}" checked>
      <span class="grow"><b>${esc(name)}</b><small>${esc(detail)}</small></span>
      <span class="gh-status" aria-live="polite"></span></label>`;
async function checkGithub() {
  const [fresh, behind] = await Promise.all([deck.githubNew(), deck.githubBehind()]);
  if (!fresh.length && !behind.length) return;
  $('ghList').innerHTML =
    (fresh.length ? `<h3>Not on this computer</h3>${fresh.map(r => ghRow('clone', r.nameWithOwner, r.name, r.description || r.nameWithOwner)).join('')}` : '') +
    (behind.length ? `<h3>Behind GitHub</h3>${behind.map(r => ghRow('pull', r.path, r.name,
      `${r.behind} new commit${r.behind > 1 ? 's' : ''} on ${r.branch || 'the current branch'}` +
      (r.ahead ? `, ${r.ahead} local commit${r.ahead > 1 ? 's' : ''} will be rebased on top (push them after)` : ''))).join('')}` : '');
  $('ghOverwrite').checked = false;
  $('ghOverwriteRow').hidden = !behind.length;
  $('ghDialog').showModal();
}
const ghBoxes = () => [...$('ghList').querySelectorAll('input')];
$('ghLater').onclick = () => $('ghDialog').close();
$('ghIgnore').onclick = async () => { await deck.githubIgnore(ghBoxes().map(b => b.value)); $('ghDialog').close(); };
$('ghClone').onclick = async () => {
  const picked = ghBoxes().filter(b => b.checked && !b.disabled);
  if (!picked.length) return $('ghDialog').close();
  const overwrite = $('ghOverwrite').checked && picked.some(b => b.dataset.kind === 'pull');
  if (overwrite && !confirm('Overwrite local files with GitHub\'s version?\n\nChanges you haven\'t committed and commits you haven\'t pushed will be replaced. A backup of them is kept inside each project, but this is hard to undo.')) return;
  const buttons = $('ghDialog').querySelectorAll('button');
  buttons.forEach(b => (b.disabled = true));
  let failed = 0;
  for (const box of picked) {
    const status = box.closest('.gh-row').querySelector('.gh-status');
    status.className = 'gh-status'; status.textContent = 'Pulling…';
    try { await (box.dataset.kind === 'pull' ? deck.githubPull(box.value, overwrite) : deck.githubClone(box.value)); status.textContent = 'Done'; box.disabled = true; }
    catch (err) { failed++; status.className = 'gh-status err'; status.textContent = errText(err); }
  }
  buttons.forEach(b => (b.disabled = false));
  await load();
  if (!failed) { $('ghDialog').close(); toast(`Pulled ${picked.length} project${picked.length > 1 ? 's' : ''} from GitHub.`); }
};

// ---------- addon sync ----------
let addonState = null;
const addonButtons = () => $('addonDialog').querySelectorAll('button:not(#addonClose)');
// fn returns the result line, shown under the status (a toast is gone before a secrets warning can be read)
async function addonRun(label, fn) {
  addonButtons().forEach(b => (b.disabled = true));
  $('addonStatus').textContent = label;
  let msg;
  try { msg = await fn(); } catch (err) { msg = errText(err); }
  await addonRefresh();
  if (msg) $('addonStatus').insertAdjacentHTML('beforeend', `<br><br>${esc(msg)}`);
}
async function addonRefresh() {
  addonButtons().forEach(b => (b.disabled = true));
  try { addonState = await deck.addonStatus(); }
  catch (err) { addonState = null; $('addonStatus').textContent = errText(err); return; }
  const { login, main, isMain } = addonState;
  $('addonStatus').innerHTML = `GitHub account <b>${esc(login)}</b>. ${isMain ? 'This is the <b>main install</b>: push from here, pull everywhere else.'
    : main ? `The main install is <b>${esc(main.name)}</b>. Only it can push; this computer can pull.`
    : 'No main install yet: any computer can push. Make your best-set-up computer the main install.'}`;
  addonButtons().forEach(b => (b.disabled = false));
  $('addonMain').hidden = isMain;
  $('addonPush').disabled = !!main && !isMain;
}
$('addonBtn').onclick = () => { $('settingsDialog').close(); $('addonDialog').showModal(); $('addonStatus').textContent = 'Checking GitHub…'; addonRefresh(); };
$('addonClose').onclick = () => $('addonDialog').close();
$('addonMain').onclick = () => {
  const other = addonState?.main;
  if (other && !confirm(`${other.name} is the main install now. Make this computer the main install instead?`)) return;
  addonRun('Making this the main install…', () => deck.addonMain());
};
$('addonPush').onclick = () => {
  if (!confirm('Replace the addons on GitHub with this computer\'s?')) return;
  addonRun('Pushing…', async () => {
    const r = await deck.addonPush();
    return r.changed ? `Pushed plugins, ${r.skills} skills, MCP servers and hooks.` : 'GitHub already has these addons.';
  });
};
$('addonPull').onclick = () => {
  if (!confirm('Replace this computer\'s CLAUDE.md, hooks and same-named skills with the ones on GitHub? Plugins and MCP servers are merged in.')) return;
  addonRun('Pulling…', async () => {
    const r = await deck.addonPull();
    return [`Pulled ${r.plugins} plugins and ${r.skills} skills${r.from ? ` from ${r.from}` : ''}. Restart Claude sessions to load them.`,
      !r.sameOs && 'Hooks and MCP servers were left alone: they were pushed from a different OS.',
      r.needSecrets.length && `Add the secrets for ${r.needSecrets.join(', ')} in ~/.claude.json.`,
      `The old files are backed up in ${r.backup}.`,
    ].filter(Boolean).join(' ');
  });
};

// ---------- installed addons, and ones the main install is missing ----------
const KINDS = { plugin: 'Plugins', skill: 'Skills', mcp: 'MCP servers' };
$('addonListBtn').onclick = async () => {
  $('settingsDialog').close();
  $('addonList').innerHTML = '<div class="dim">Loading…</div>';
  $('addonListDialog').showModal();
  try {
    const a = await deck.addonInstalled();
    const group = (title, items) => `<h3>${title} <span class="dim">${items.length}</span></h3>` +
      (items.length ? items.map(i => `<div class="gh-row"><span class="grow"><b>${esc(i.name ?? i)}</b>${i.on === false ? '<small>Turned off</small>' : ''}</span></div>`).join('') : '<div class="dim">None</div>');
    $('addonList').innerHTML = group('Plugins', a.plugins) + group('Skills', a.skills) + group('MCP servers', a.mcpServers) +
      group('Marketplaces', a.marketplaces) + group('Hooks', a.hooks);
  } catch (err) { $('addonList').textContent = errText(err); }
};
$('addonListClose').onclick = () => $('addonListDialog').close();

let addonMissing = [];
async function checkAddons() {
  try { addonMissing = await deck.addonCheck(); } catch { return; } // quiet at startup: Sync… shows the errors
  if (!addonMissing.length) return;
  $('addonNewList').innerHTML = Object.entries(KINDS).map(([kind, title]) => {
    const items = addonMissing.map((m, i) => ({ ...m, i })).filter(m => m.kind === kind);
    return items.length ? `<h3>${title}</h3>` + items.map(m => `<label class="gh-row"><input type="checkbox" value="${m.i}" checked>
      <span class="grow"><b>${esc(m.name)}</b><small>On ${esc(m.from.join(', '))}</small></span></label>`).join('') : '';
  }).join('');
  $('addonNewDialog').showModal();
}
const addonNewPicked = () => [...$('addonNewList').querySelectorAll('input:checked')].map(b => addonMissing[b.value]);
$('addonNewLater').onclick = () => $('addonNewDialog').close();
$('addonNewIgnore').onclick = async () => { await deck.addonDismiss(addonMissing.map(m => m.key)); $('addonNewDialog').close(); };
$('addonNewAdd').onclick = async () => {
  const picked = addonNewPicked();
  if (!picked.length) return $('addonNewDialog').close();
  const buttons = $('addonNewDialog').querySelectorAll('button');
  buttons.forEach(b => (b.disabled = true));
  try {
    const r = await deck.addonAdopt(picked.map(({ kind, name, install }) => ({ kind, name, install })));
    $('addonNewDialog').close();
    toast([`Added ${r.added} addon${r.added === 1 ? '' : 's'}. Restart Claude sessions to load them, and push from Settings → Addons to share them.`,
      r.needSecrets.length && `Add the secrets for ${r.needSecrets.join(', ')} in ~/.claude.json.`].filter(Boolean).join(' '));
  } catch (err) { toast(errText(err)); }
  finally { buttons.forEach(b => (b.disabled = false)); }
};
// ---------- permissions ----------
const PERM_LISTS = { allow: ['Always allowed', 'Claude does these without asking'], ask: ['Always ask', 'Claude asks every time, even in Auto'], deny: ['Never allowed', 'Claude is blocked from these'] };
let perms;
// ready-made rules: ticking one puts its rules in that list, unticking takes them out
const PRESETS = [
  ['allow', 'Look at git: status, diff, log, branch', ['Bash(git status:*)', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git branch:*)']],
  ['allow', 'List and search files: ls, find, grep', ['Bash(ls:*)', 'Bash(find:*)', 'Bash(grep:*)', 'Bash(rg:*)']],
  ['allow', 'Run tests, builds and linters (npm)', ['Bash(npm test:*)', 'Bash(npm run test:*)', 'Bash(npm run build:*)', 'Bash(npm run lint:*)']],
  ['allow', 'Edit files', ['Edit']],
  ['allow', 'Search the web', ['WebSearch']],
  ['allow', 'Read GitHub pages', ['WebFetch(domain:github.com)', 'WebFetch(domain:raw.githubusercontent.com)']],
  ['ask', 'Commit and push to git', ['Bash(git commit:*)', 'Bash(git push:*)']],
  ['ask', 'Install packages', ['Bash(npm install:*)', 'Bash(pip install:*)']],
  ['ask', 'Publish or merge on GitHub', ['Bash(gh pr merge:*)', 'Bash(gh release:*)', 'Bash(npm publish:*)']],
  ['deny', 'Read secrets: .env files and SSH keys', ['Read(**/.env)', 'Read(**/.env.*)', 'Read(~/.ssh/**)']],
  ['deny', 'Delete folders with rm -rf', ['Bash(rm -rf:*)']],
  ['deny', 'Run commands as admin (sudo)', ['Bash(sudo:*)']],
  ['deny', 'Force-push in git', ['Bash(git push --force:*)', 'Bash(git push -f:*)']],
];
// a mode set outside Inarch (plan, bypassPermissions) still shows, under its own name
const showMode = (sel, mode) => { if (![...sel.options].some(o => o.value === mode)) sel.add(new Option(mode, mode)); sel.value = mode; };
const permRow = r => `<li><code>${esc(r)}</code><button class="icon-btn" data-perm-del aria-label="Remove ${esc(r)}">×</button></li>`;
function renderPerms() {
  $('permsPresets').innerHTML = '<h3>Common rules</h3>' + Object.entries(PERM_LISTS).map(([k, [title]]) => `<fieldset><legend>${title}</legend>` +
    PRESETS.map((p, i) => [p, i]).filter(([p]) => p[0] === k).map(([[, label, rules], i]) =>
      `<label class="perm-preset" title="${esc(rules.join('\n'))}"><input type="checkbox" data-preset="${i}" ${rules.every(r => perms[k].includes(r)) ? 'checked' : ''}> ${esc(label)}</label>`).join('') + '</fieldset>').join('');
  $('permsLists').innerHTML = Object.entries(PERM_LISTS).map(([k, [title, hint]]) => `<section class="perm-list" data-list="${k}">
    <h3>${title} <small class="dim">${hint}</small></h3><ul>${perms[k].map(permRow).join('') || '<li class="dim">None</li>'}</ul>
    <form class="perm-add"><input placeholder="Add a rule, e.g. Bash(git status)" aria-label="Add a rule to ${title}"><button class="ghost-btn">Add</button></form></section>`).join('');
}
$('permsBtn').onclick = async () => {
  try { perms = await deck.permsGet(); } catch (err) { return toast(errText(err)); }
  $('settingsDialog').close();
  showMode($('permsMode'), perms.mode);
  $('permsFile').textContent = perms.file;
  renderPerms();
  $('permsDialog').showModal();
};
$('permsLists').addEventListener('submit', e => {
  e.preventDefault();
  const input = e.target.querySelector('input'), rule = input.value.trim(), k = e.target.closest('[data-list]').dataset.list;
  if (!rule) return;
  for (const l of Object.keys(PERM_LISTS)) perms[l] = perms[l].filter(r => r !== rule); // a rule lives in one list
  perms[k].push(rule);
  renderPerms();
  $('permsLists').querySelector(`[data-list="${k}"] input`).focus();
});
$('permsPresets').addEventListener('change', e => {
  const [k, , rules] = PRESETS[e.target.dataset.preset] || [];
  if (!k) return;
  for (const l of Object.keys(PERM_LISTS)) perms[l] = perms[l].filter(r => !rules.includes(r)); // a rule lives in one list
  if (e.target.checked) perms[k].push(...rules);
  renderPerms();
});
$('permsLists').addEventListener('click', e => {
  const b = e.target.closest('[data-perm-del]');
  if (!b) return;
  const k = b.closest('[data-list]').dataset.list, rule = b.closest('li').querySelector('code').textContent;
  perms[k] = perms[k].filter(r => r !== rule);
  renderPerms();
});
$('permsCancel').onclick = () => $('permsDialog').close();
$('permsSave').onclick = async () => {
  try {
    await deck.permsSet({ mode: $('permsMode').value, allow: perms.allow, ask: perms.ask, deny: perms.deny });
    $('permsDialog').close();
    toast('Permissions saved. New sessions use them; open ones keep their own.');
  } catch (err) { toast(errText(err)); }
};

// one startup dialog at a time: the addon one waits for the GitHub one
const afterClose = d => (d.open ? new Promise(r => d.addEventListener('close', r, { once: true })) : null);

async function addFolder() {
  const dir = await deck.pickFolder();
  if (!dir) return;
  await load();
  show({ type: 'project', path: dir });
}

$('newChatBtn').onclick = () => goClaude('new');
$('chatSearch').oninput = renderChatSide;
$('newBtn').onclick = () => { if (view.type === 'chat') return goClaude('new'); show({ type: 'home' }); $('homeComposer').querySelector('textarea').focus(); };
$('addFolder').onclick = addFolder;
$('refresh').onclick = async () => { await Promise.all([load(), loadUsage()]); toast(`${projects.length} projects found`); };
$('search').oninput = renderSidebar;
// a plain mouse wheel scrolls the tab bar sideways
$('tabs').addEventListener('wheel', e => { if (!e.deltaX) $('tabs').scrollLeft += e.deltaY; }, { passive: true });
document.addEventListener('keydown', e => {
  if (!e.ctrlKey) return;
  const k = e.key.toLowerCase();
  if (e.shiftKey && k === 't') { e.preventDefault(); $('newBtn').click(); }
  if (e.shiftKey && k === 'w' && view.type === 'term') { e.preventDefault(); closeTerm(view.id); }
  if (e.shiftKey && k === 'f' && view.type === 'term') { e.preventDefault(); openFind(); }
  if (e.shiftKey && k === 'p' && !e.target.closest('.xterm')) { e.preventDefault(); togglePreview(); }
  if (e.key === 'Tab' && terms.size) {
    e.preventDefault();
    const ids = [...terms.keys()];
    const i = view.type === 'term' ? ids.indexOf(view.id) : -1;
    show({ type: 'term', id: ids[(i + (e.shiftKey ? -1 : 1) + ids.length) % ids.length] });
  }
});

load().then(() => { show({ type: 'home' }); checkGithub().catch(() => {}).then(() => afterClose($('ghDialog'))).then(checkAddons).then(() => afterClose($('addonNewDialog'))).then(() => checkUpdates(true)); });
if (cachedUsage()) renderUsage(cachedUsage());
loadUsage(); loadProfiles();
deck.version().then(v => ($('version').textContent = $('settingsVersion').textContent = v));
