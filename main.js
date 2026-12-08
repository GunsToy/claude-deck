const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, Menu, session } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');
const { execFile, execFileSync } = require('child_process');
const { autoUpdater } = require('electron-updater');
const pty = require('@lydell/node-pty');
const crypto = require('crypto');
const lib = require('./lib');
const addons = require('./addons');
const version = require('./build/version');

const IS_WIN = process.platform === 'win32';
// renamed from Claude Deck: keep pins, the sync install-id and the sync checkout where existing installs have them
app.setPath('userData', path.join(app.getPath('appData'), 'Claude Deck'));
// launched from a desktop menu, PATH lacks what ~/.bashrc adds (brew, nvm), so claude's MCP servers and npx go missing.
// Markers because interactive shells may print a banner.
if (!IS_WIN) {
  try {
    const out = execFileSync(process.env.SHELL || '/bin/bash', ['-ilc', 'printf "__DECK_PATH__%s__DECK_PATH__" "$PATH"'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    const m = out.match(/__DECK_PATH__(.*)__DECK_PATH__/);
    if (m?.[1]) process.env.PATH = m[1];
  } catch { /* keep the inherited PATH */ }
}
// A profile is a separate Claude Code config folder (CLAUDE_CONFIG_DIR): its own history, settings, CLAUDE.md and login.
// null is the normal ~/.claude. Sessions already open keep the profile they started with.
const PROFILES = path.join(os.homedir(), '.claude-profiles');
const profileFile = () => path.join(app.getPath('userData'), 'profile.json');
const readProfile = () => { try { return JSON.parse(fs.readFileSync(profileFile(), 'utf8')).active || null; } catch { return null; } };
const configDir = () => { const n = readProfile(); return n ? path.join(PROFILES, n) : path.join(os.homedir(), '.claude'); };
const claudeProjects = () => path.join(configDir(), 'projects');
const profileNames = () => { try { return fs.readdirSync(PROFILES).filter(n => isDir(path.join(PROFILES, n))); } catch { return []; } };
ipcMain.handle('profiles', () => ({ active: readProfile(), names: profileNames() }));
ipcMain.handle('profile:set', (e, name) => {
  if (name && !profileNames().includes(name)) throw new Error('That person was not found.');
  fs.writeFileSync(profileFile(), JSON.stringify({ active: name || null }));
});
ipcMain.handle('profile:add', (e, name) => {
  name = String(name).trim();
  if (!validName(name)) throw new Error('Please use a short name with letters or numbers only, like Sam.');
  fs.mkdirSync(path.join(PROFILES, name), { recursive: true });
  fs.writeFileSync(profileFile(), JSON.stringify({ active: name }));
  githubFolder();
});
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const readJson = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; } };
// Each person's own pins, ignored GitHub repos, GitHub folder and GitHub account, keyed by profile name ('' is the main setup).
// People see only their own projects: their Claude history, their pins, and the repos in their GitHub folder.
const peopleFile = () => path.join(app.getPath('userData'), 'people.json');
// before people.json, pins and ignored repos were shared by everyone: they stay with the main setup
const readPeople = () => readJson(peopleFile(), null) || { '': {
  pins: readJson(path.join(app.getPath('userData'), 'pins.json'), []),
  ignored: readJson(path.join(app.getPath('userData'), 'github-ignored.json'), []),
} };
const writePeople = all => fs.writeFileSync(peopleFile(), JSON.stringify(all, null, 2));
const person = () => readPeople()[readProfile() || ''] || {};
const updatePerson = patch => { const all = readPeople(), k = readProfile() || ''; all[k] = { ...all[k], ...patch }; writePeople(all); };
const readPins = () => person().pins || [];
const writePins = pins => updatePerson({ pins });
const readIgnored = () => person().ignored || [];
// where a person's GitHub repos are cloned and scanned for: the one they picked, else ~/github/<name>; the main setup's is home
const defaultFolder = name => path.join(os.homedir(), 'github', name);
const folderOf = (name, all = readPeople()) => all[name]?.githubFolder || (name ? defaultFolder(name) : os.homedir());
// created on first use, so a new person has somewhere for their clones straight away
const githubFolder = () => { const dir = folderOf(readProfile() || ''); fs.mkdirSync(dir, { recursive: true }); return dir; };
const myProjects = () => {
  const all = readPeople(), me = readProfile() || '', root = githubFolder();
  const others = ['', ...profileNames()].filter(k => k !== me).map(k => folderOf(k, all)).filter(d => d !== os.homedir());
  return lib.listProjects({ pins: readPins(), claudeDir: claudeProjects(), roots: [root], skip: others });
};
ipcMain.handle('person:get', () => ({ githubFolder: githubFolder(), githubOwner: person().githubOwner || '' }));
ipcMain.handle('person:folder', async e => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Pick the folder for this person\'s GitHub projects', properties: ['openDirectory', 'createDirectory'] });
  const dir = r.canceled ? null : r.filePaths[0];
  if (!dir) return null;
  // home would hold everyone's projects, and hide them all from the main setup
  if (readProfile() && path.resolve(dir) === path.resolve(os.homedir())) throw new Error('Pick a folder inside your home folder, like ~/github/Sam.');
  updatePerson({ githubFolder: dir });
  return dir;
});
ipcMain.handle('person:owner', (e, owner) => {
  owner = String(owner || '').trim().replace(/^@/, '');
  if (owner && !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) throw new Error('That isn\'t a GitHub account name.');
  updatePerson({ githubOwner: owner || undefined });
});
// MCP config giving each Claude session a read-only screenshot tool, run by this Electron binary in Node mode,
// plus a hook that only lets it run when the user's latest message says "look".
// The script is unpacked from the asar so the child processes can read it as a plain file.
function screenTool() {
  const dir = app.getPath('userData');
  const script = path.join(__dirname, 'screen-mcp.js').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  const mcp = path.join(dir, 'screen-mcp.json'), settings = path.join(dir, 'screen-settings.json');
  fs.writeFileSync(mcp, JSON.stringify({ mcpServers: { 'inarch-screen': { type: 'stdio', command: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: '1' } } } }, null, 2));
  // hooks run in a shell (Git Bash on Windows), so forward slashes and an inline env var
  const q = p => `"${p.replace(/\\/g, '/')}"`;
  fs.writeFileSync(settings, JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'mcp__inarch-screen__screenshot', hooks: [{ type: 'command', command: `ELECTRON_RUN_AS_NODE=1 ${q(process.execPath)} ${q(script)} --gate` }] }] } }, null, 2));
  return ['--settings', settings, '--mcp-config', mcp];
}

// packaged builds carry the version build/dist.js gave them; a dev run works it out from git
ipcMain.handle('version', () => { try { return app.isPackaged ? app.getVersion() : `${version(__dirname)}-dev`; } catch { return app.getVersion(); } });

ipcMain.handle('projects', async () => (await myProjects()).map(p => ({
  ...p, graphUrl: p.hasGraph ? pathToFileURL(path.join(p.path, 'graphify-out', 'graph.html')).href : null,
})));
ipcMain.handle('sessions', (e, claudeDir) => path.dirname(claudeDir) === claudeProjects() ? lib.sessions(claudeDir) : []);
ipcMain.handle('recent', () => lib.recentSessions(claudeProjects()));
ipcMain.handle('report', (e, dir) => fs.promises.readFile(path.join(dir, 'graphify-out', 'GRAPH_REPORT.md'), 'utf8').catch(() => null));
ipcMain.handle('open-folder', (e, dir) => isDir(dir) && shell.openPath(dir));
ipcMain.handle('clip:read', () => clipboard.readText());
ipcMain.handle('clip:write', (e, t) => clipboard.writeText(String(t)));
// resolves to 'copy', 'paste' or null when the menu closes without a pick
ipcMain.handle('clip:menu', (e, canCopy) => new Promise(resolve => {
  let pick = null;
  Menu.buildFromTemplate([
    { label: 'Copy', enabled: !!canCopy, click: () => { pick = 'copy'; } },
    { label: 'Paste', enabled: !!clipboard.readText(), click: () => { pick = 'paste'; } },
  ]).popup({ window: BrowserWindow.fromWebContents(e.sender), callback: () => resolve(pick) });
}));
ipcMain.handle('pin:pick', async e => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  writePins([...new Set([...readPins(), r.filePaths[0]])]);
  return r.filePaths[0];
});
ipcMain.handle('pick-target', async e => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Pick an app or binary to reverse engineer', properties: ['openFile'] });
  return r.canceled ? null : r.filePaths[0] || null;
});
ipcMain.handle('pin:remove', (e, dir) => writePins(readPins().filter(p => p !== dir)));

// The same numbers Claude Code's /usage shows, read with Claude Code's own login.
ipcMain.handle('usage', async () => {
  let o;
  try { o = JSON.parse(fs.readFileSync(path.join(configDir(), '.credentials.json'), 'utf8')).claudeAiOauth; } catch { /* not signed in */ }
  if (!o?.accessToken) return { signedOut: true };
  // refreshing here would rotate Claude Code's refresh token under it, so leave that to Claude Code
  if (o.expiresAt < Date.now()) return { error: 'Login expired. Start a Claude session to renew it.' };
  try {
    const r = await fetch('https://api.anthropic.com/api/oauth/usage', {
      headers: { Authorization: `Bearer ${o.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20' }, signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    return { session: d.five_hour, week: d.seven_day };
  } catch { return { error: 'Usage is unavailable right now.' }; }
});

// GIT_TERMINAL_PROMPT=0: no terminal to answer a credential prompt, so fail instead of hanging
const sh = (cmd, args, { cwd, timeout = 0, env = {} }, onOut) => new Promise((res, rej) => {
  const p = execFile(cmd, args, { cwd, timeout, maxBuffer: 64 << 20, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env } },
    (err, out, errOut) => {
      if (!err) return res(out.trim());
      // git ends with a bare "Aborting"; its error:/fatal: line is the one that explains
      const lines = String(errOut || err.message).trim().split('\n');
      rej(new Error((lines.find(l => /^(error|fatal): /.test(l)) || lines.pop()).replace(/^(error|fatal): /, '')));
    });
  if (onOut) { p.stdout.on('data', onOut); p.stderr.on('data', onOut); }
});
// A person can sign in to their own GitHub account: their gh login lives in their profile folder (GH_CONFIG_DIR),
// and git authenticates through it, so their repos, clones and pulls never use the main setup's account.
const ownGithub = () => !!(readProfile() && person().ownGithub);
// The GIT_CONFIG_* pair swaps github.com's credential helper for gh's (the empty value clears the usual one).
const ghEnv = () => (ownGithub() ? {
  GH_CONFIG_DIR: path.join(configDir(), 'gh'),
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'credential.https://github.com.helper', GIT_CONFIG_VALUE_0: '',
  GIT_CONFIG_KEY_1: 'credential.https://github.com.helper', GIT_CONFIG_VALUE_1: '!gh auth git-credential',
} : {});
const pgh = (args, opts) => sh('gh', args, { ...opts, env: ghEnv() });
const pgit = (args, opts) => sh('git', args, { ...opts, env: ghEnv() });
ipcMain.handle('person:github', async () => {
  if (!ownGithub()) return { own: false };
  try { return { own: true, login: await pgh(['api', 'user', '--jq', '.login'], { cwd: os.homedir(), timeout: 30000 }) }; }
  catch { return { own: true, login: null }; }
});
ipcMain.handle('person:own', (e, on) => {
  if (!readProfile()) throw new Error('The main setup always uses the GitHub account gh is signed in to.');
  updatePerson({ ownGithub: !!on || undefined });
});
// Updates come from this repo's public GitHub Releases (published by `npm run release`),
// as configured by build.publish in package.json
let updateInfo = null;
async function updater() {
  autoUpdater.autoDownload = false;
  autoUpdater.disableWebInstaller = true;
  return autoUpdater;
}
ipcMain.handle('update:check', async () => {
  if (!app.isPackaged) throw new Error('This copy runs from source: update it with git pull.');
  const r = await (await updater()).checkForUpdates();
  updateInfo = r?.isUpdateAvailable ? r.updateInfo : null;
  return { available: !!updateInfo, version: updateInfo?.version };
});
ipcMain.handle('update:install', async e => {
  if (!updateInfo) throw new Error('Check for updates first.');
  const u = await updater();
  const progress = p => e.sender.send('update:step', 'Downloading…', Math.round(p.percent));
  u.on('download-progress', progress);
  e.sender.send('update:step', 'Downloading…', 0);
  try { await u.downloadUpdate(); } finally { u.off('download-progress', progress); }
  e.sender.send('update:step', 'Installing…', 100);
  // silent install, then start the new version
  setImmediate(() => u.quitAndInstall(true, true));
});

// Your GitHub repos (via the signed-in gh CLI) that aren't on this computer yet
let offered = new Set();
ipcMain.handle('github:new', async () => {
  const owner = person().githubOwner;
  let repos;
  try {
    repos = JSON.parse(await pgh(['repo', 'list', ...(owner ? [owner] : []), '--no-archived', '--limit', '200', '--json', 'nameWithOwner,name,description'], { cwd: os.homedir(), timeout: 30000 }));
  } catch { return []; } // gh missing or signed out: nothing to offer
  const ignored = new Set(readIgnored());
  const missing = lib.missingRepos(repos, await myProjects()).filter(r => !ignored.has(r.nameWithOwner));
  offered = new Set(missing.map(r => r.nameWithOwner));
  return missing;
});
ipcMain.handle('github:clone', async (e, nameWithOwner) => {
  if (!offered.has(nameWithOwner)) throw new Error(`${nameWithOwner} wasn't offered for cloning.`);
  const root = githubFolder();
  const dest = path.join(root, nameWithOwner.split('/')[1]);
  if (fs.existsSync(dest)) throw new Error(`${dest} already exists.`);
  await pgh(['repo', 'clone', nameWithOwner, dest], { cwd: root });
  return dest;
});
// Local GitHub clones whose branch is behind its upstream
let offeredPull = new Set();
ipcMain.handle('github:behind', async () => {
  const ignored = new Set(readIgnored());
  const repos = (await myProjects()).filter(p => p.remote && !ignored.has(p.path));
  const behind = (await Promise.all(repos.map(async p => {
    try {
      await pgit(['fetch', '--quiet'], { cwd: p.path, timeout: 30000 });
      const [ahead, n] = (await pgit(['rev-list', '--left-right', '--count', 'HEAD...@{u}'], { cwd: p.path })).trim().split(/\s+/).map(Number);
      return n ? { path: p.path, name: p.name, branch: p.branch, behind: n, ahead } : null;
    } catch { return null; } // no upstream, offline, or no access
  }))).filter(Boolean);
  offeredPull = new Set(behind.map(r => r.path));
  return behind;
});
ipcMain.handle('github:pull', async (e, dir, overwrite = false) => {
  if (!offeredPull.has(dir)) throw new Error(`${dir} wasn't offered for pulling.`);
  if (overwrite) {
    // make GitHub's version win, but keep a way back: unsaved edits go to a stash, local commits to a backup branch
    const opt = { cwd: dir, timeout: 120000 };
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    if (await pgit(['status', '--porcelain', '--untracked-files=no'], opt)) await pgit(['stash', 'push', '-m', `Inarch overwrite ${stamp}`], opt);
    await pgit(['branch', `inarch-backup-${stamp}`], opt);
    return pgit(['reset', '--hard', '@{u}'], opt);
  }
  const ahead = Number(await pgit(['rev-list', '--count', '@{u}..HEAD'], { cwd: dir }));
  if (!ahead) return pgit(['pull', '--ff-only'], { cwd: dir, timeout: 120000 });
  // local commits not on GitHub: a fast-forward can't work, so replay them on top
  try { await pgit(['pull', '--rebase', '--autostash'], { cwd: dir, timeout: 120000 }); }
  catch (err) {
    await pgit(['rebase', '--abort'], { cwd: dir }).catch(() => {});
    throw new Error(`Your ${ahead} local commit${ahead > 1 ? 's' : ''} conflict with GitHub. Rebase by hand.`);
  }
});
// keys are "owner/name" for new repos and folder paths for ones that are behind
ipcMain.handle('github:ignore', (e, keys) =>
  updatePerson({ ignored: [...new Set([...readIgnored(), ...keys.filter(k => offered.has(k) || offeredPull.has(k))])] }));

// Addon sync through a private <you>/claude-deck-sync repo. Only the main install, once one is set, can push.
const syncDir = () => path.join(app.getPath('userData'), 'addon-sync');
const installId = () => {
  const f = path.join(app.getPath('userData'), 'install-id');
  try { return fs.readFileSync(f, 'utf8'); } catch { const id = crypto.randomUUID(); fs.writeFileSync(f, id); return id; }
};
const addonOpts = () => ({ home: os.homedir(), platform: process.platform, people: peopleFile(), backup: path.join(app.getPath('userData'), 'addon-backup') });
// gh as the credential helper for this repo only, so pushing needs no `gh auth setup-git`
const git = args => sh('git', ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential',
  '-c', 'user.name=Inarch', '-c', 'user.email=claude-deck@users.noreply.github.com', ...args], { cwd: syncDir(), timeout: 120000 });
let syncing = false;
// Clones the sync repo (creating it on GitHub only when `create`) and checks out GitHub's latest: the local clone is only a workspace
async function syncRepo(fn, create = false) {
  if (syncing) throw new Error('Addon sync is already running.');
  syncing = true;
  try {
    let login;
    try { login = await sh('gh', ['api', 'user', '--jq', '.login'], { cwd: os.homedir(), timeout: 30000 }); }
    catch { throw new Error('Sign in to GitHub first: run gh auth login in a shell.'); }
    const repo = `${login}/claude-deck-sync`;
    if (!isDir(path.join(syncDir(), '.git'))) {
      fs.rmSync(syncDir(), { recursive: true, force: true });
      try { await sh('gh', ['repo', 'view', repo, '--json', 'name'], { cwd: os.homedir(), timeout: 30000 }); }
      catch {
        if (!create) return await fn({ login, deck: {}, isMain: false });
        await sh('gh', ['repo', 'create', repo, '--private', '--description', 'Claude Code addons synced by Inarch'], { cwd: os.homedir(), timeout: 30000 });
      }
      await sh('gh', ['repo', 'clone', repo, syncDir()], { cwd: os.homedir(), timeout: 120000 });
    }
    await git(['fetch', 'origin']);
    if (await git(['ls-remote', '--heads', 'origin', 'main'])) await git(['checkout', '-f', '-B', 'main', 'origin/main']);
    else await git(['symbolic-ref', 'HEAD', 'refs/heads/main']); // new, empty repo
    await git(['clean', '-fdx']);
    const deck = addons.readJson(path.join(syncDir(), 'deck.json'));
    return await fn({ login, deck, isMain: deck.main?.id === installId() });
  } finally { syncing = false; }
}
async function commitPush(message) {
  await git(['add', '-A']);
  if (!(await git(['status', '--porcelain']))) return false;
  await git(['commit', '-m', message]);
  // another install may have pushed its report meanwhile; each writes its own folder, so a rebase is clean
  try { await git(['push', 'origin', 'main']); }
  catch { await git(['pull', '--rebase', 'origin', 'main']); await git(['push', 'origin', 'main']); }
  return true;
}
ipcMain.handle('addons:status', () => syncRepo(async ({ login, deck, isMain }) => ({ login, main: deck.main || null, isMain })));
ipcMain.handle('addons:push', () => syncRepo(async ({ deck, isMain }) => {
  if (deck.main && !isMain) throw new Error(`Only the main install (${deck.main.name}) can push. Make this the main install first.`);
  const r = addons.exportAddons(syncDir(), addonOpts());
  return { ...r, changed: await commitPush(`Addons from ${os.hostname()}`) };
}, true));
ipcMain.handle('addons:pull', () => syncRepo(async ({ deck }) => {
  if (!fs.existsSync(path.join(syncDir(), 'settings.json'))) throw new Error('Nothing to pull yet. Push from your main install first.');
  return { ...addons.importAddons(syncDir(), addonOpts()), from: deck.main?.name || null, backup: addonOpts().backup };
}));
ipcMain.handle('addons:installed', () => addons.installed(addonOpts()));
// At startup, on a computer that has used sync: another install reports its addons; the main one gets back what it lacks
const dismissedFile = () => path.join(app.getPath('userData'), 'addon-dismissed.json');
ipcMain.handle('addons:check', () => {
  if (!isDir(path.join(syncDir(), '.git'))) return [];
  return syncRepo(async ({ deck, isMain }) => {
    if (!deck.main) return [];
    if (!isMain) {
      addons.reportAddons(syncDir(), { id: installId(), name: os.hostname(), ...addonOpts() });
      await commitPush(`Addons on ${os.hostname()}`);
      return [];
    }
    const dismissed = new Set(addons.readJson(dismissedFile()).keys || []);
    return addons.missingAddons(syncDir(), { ...addonOpts(), selfId: installId() }).filter(m => !dismissed.has(m.key));
  });
});
ipcMain.handle('addons:adopt', (e, picks) => syncRepo(async () =>
  ({ ...addons.adoptAddons(syncDir(), Array.isArray(picks) ? picks : [], addonOpts()), backup: addonOpts().backup })));
ipcMain.handle('addons:dismiss', (e, keys) => {
  const old = addons.readJson(dismissedFile()).keys || [];
  addons.writeJson(dismissedFile(), { keys: [...new Set([...old, ...(Array.isArray(keys) ? keys.map(String) : [])])] });
});
ipcMain.handle('addons:main', () => syncRepo(async ({ deck }) => {
  addons.writeJson(path.join(syncDir(), 'deck.json'), { ...deck, main: { id: installId(), name: os.hostname(), platform: process.platform } });
  await commitPush(`Make ${os.hostname()} the main install`);
}, true));

const terms = new Map();
let nextId = 1;

// HTML pages and images a session creates or changes, for the preview pane. Dot folders and dependency dirs are noise.
const NOISE = /(^|[\\/])(\.[^\\/]*|node_modules|__pycache__|venv|AppData)([\\/]|$)/;
const PREVIEWABLE = /\.(html?|png|jpe?g|gif|webp|svg)$/i;
const watchers = new Map();
const previewable = new Set();
function watchCwd(id, cwd, wc) {
  try {
    // On Linux, recursive fs.watch walks the tree synchronously: in ~ that froze the window ~30s, then threw an uncaught EACCES.
    // shortcut: Linux previews only files written to the session's top folder; upgrade with an async walk that skips node_modules/.git
    const w = fs.watch(cwd, { recursive: process.platform !== 'linux' }, (ev, name) => {
      if (!name || !PREVIEWABLE.test(name) || NOISE.test(name)) return;
      const file = path.join(cwd, name);
      fs.stat(file, (err, st) => {
        if (err || !st.isFile() || wc.isDestroyed()) return;
        previewable.add(file);
        wc.send('preview:file', file, cwd);
      });
    });
    w.on('error', () => unwatch(id));
    watchers.set(id, w);
  } catch { /* no preview for this folder */ }
}
const unwatch = id => { watchers.get(id)?.close(); watchers.delete(id); };
// Renders an HTML page the way a browser would (its CSS, fonts, scripts) in a hidden window and returns a full-page screenshot
async function snapshot(file) {
  const w = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true } });
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const settle = () => new Promise(r => setTimeout(r, 600));
  try {
    await w.loadFile(file).catch(() => { /* a failed subresource still leaves a page to show */ });
    await settle(); // web fonts and script-built styles
    const h = await w.webContents.executeJavaScript('Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0)').catch(() => 800);
    // shortcut: pages taller than 8000px are cut off, past the GPU texture limit capturePage can handle
    w.setContentSize(1280, Math.min(Math.max(h, 800), 8000));
    await settle();
    return (await w.webContents.capturePage()).toDataURL();
  } finally { w.destroy(); }
}
// only paths a session watcher reported, so the page can't read arbitrary files
ipcMain.handle('preview:read', async (e, file) => {
  if (!previewable.has(file)) return null;
  const st = await fs.promises.stat(file).catch(() => null);
  if (!st?.isFile()) return null;
  return /\.html?$/i.test(file) ? snapshot(file) : pathToFileURL(file).href;
});
// The environment every session runs in, terminal or conversation
function sessionEnv() {
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
  // if Deck was itself launched from a Claude session, these would make every child session think it's nested
  if (readProfile()) env.CLAUDE_CONFIG_DIR = configDir();
  Object.assign(env, ghEnv()); // gh and git push in their sessions use their own GitHub login
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT']) delete env[k];
  return env;
}

ipcMain.handle('pty:spawn', (e, { cwd, kind, args = [], cols = 100, rows = 30 }) => {
  if (!isDir(cwd)) throw new Error(`Folder not found: ${cwd}`);
  let file, argv;
  if (kind === 'shell') {
    [file, argv] = IS_WIN ? ['powershell.exe', ['-NoLogo']] : [process.env.SHELL || '/bin/bash', []];
  } else if (kind === 'gh-login') {
    [file, argv] = ['gh', ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web']];
  } else if (kind === 'rea-setup') {
    [file, argv] = IS_WIN ? ['cmd.exe', ['/c', 'npx', 'rea-agents', 'setup']] : ['npx', ['rea-agents', 'setup']];
  } else {
    const claude = lib.findClaude();
    if (!claude) throw new Error('Claude Code is not installed or not on PATH.');
    // last, because --mcp-config takes several values and would swallow a prompt after it
    args = [...args, ...screenTool()];
    [file, argv] = claude.endsWith('.cmd') ? ['cmd.exe', ['/c', claude, ...args]] : [claude, args];
  }
  const p = pty.spawn(file, argv, { name: 'xterm-256color', cwd, cols, rows, env: sessionEnv() });
  const id = nextId++;
  const wc = e.sender;
  terms.set(id, p);
  if (kind !== 'rea-setup' && kind !== 'gh-login') watchCwd(id, cwd, wc);
  p.onData(d => { if (!wc.isDestroyed()) wc.send('pty:data', id, d); });
  p.onExit(({ exitCode }) => { terms.delete(id); unwatch(id); if (!wc.isDestroyed()) wc.send('pty:exit', id, exitCode); });
  return id;
});
ipcMain.on('pty:write', (e, id, d) => terms.get(id)?.write(d));
ipcMain.on('pty:resize', (e, id, c, r) => { try { terms.get(id)?.resize(c, r); } catch { /* pty already gone */ } });
// Match the native window buttons and the window's background to the app's light or dark theme
ipcMain.on('theme', (e, c) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const hex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  if (!win || !hex(c?.bg) || !hex(c.chrome) || !hex(c.symbol)) return;
  win.setBackgroundColor(c.bg);
  try { win.setTitleBarOverlay({ color: c.chrome, symbolColor: c.symbol }); } catch { /* no overlay on this platform */ }
});
ipcMain.on('pty:kill', (e, id) => { terms.get(id)?.kill(); terms.delete(id); unwatch(id); });

// ---------- conversation sessions: Claude Code driven through the Agent SDK, drawn by the renderer ----------
const chats = new Map(); // id -> { push, end, interrupt, asks }
let agentSdk;
let nextAsk = 1;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const userMessage = text => ({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, origin: { kind: 'human' } });

// how much Claude may do without asking, as Shift+Tab picks in the terminal; 'default' keeps the person's own settings
const MODES = ['default', 'acceptEdits', 'auto'];
ipcMain.handle('chat:start', async (e, { cwd, prompt, resume, cont }) => {
  if (!isDir(cwd)) throw new Error(`Folder not found: ${cwd}`);
  if (resume && !UUID.test(resume)) throw new Error('That session id is not valid.');
  const claude = lib.findClaude();
  if (!claude) throw new Error('Claude Code is not installed or not on PATH.');
  agentSdk ??= await import('@anthropic-ai/claude-agent-sdk'); // ESM only
  const id = nextId++;
  const wc = e.sender;
  const send = (...a) => { if (!wc.isDestroyed()) wc.send(...a); };

  // prompts the person types, fed to Claude Code as they arrive; the session stays open between turns
  const queue = [];
  let wake = null, done = false;
  async function* input() {
    while (!done) {
      if (queue.length) yield queue.shift();
      else await new Promise(r => (wake = r));
    }
  }
  const push = m => { queue.push(m); wake?.(); wake = null; };
  if (typeof prompt === 'string' && prompt.trim()) push(userMessage(prompt));

  const asks = new Map(); // permission questions waiting for the person: askId -> { resolve, suggestions }
  const abort = new AbortController();
  const [, settings, , mcp] = screenTool();
  const options = {
    cwd, env: sessionEnv(), abortController: abort, pathToClaudeCodeExecutable: claude,
    systemPrompt: { type: 'preset', preset: 'claude_code' }, // the same prompt as a terminal session, not the SDK's minimal one
    extraArgs: { settings, 'mcp-config': mcp }, // the screen tool and its "look" gate, as terminal sessions get them
    canUseTool: (tool, toolInput, { signal, suggestions }) => new Promise(resolve => {
      const ask = nextAsk++;
      // Claude's multiple-choice questions come through here too: the answers go back inside the tool's input
      if (tool === 'AskUserQuestion' && Array.isArray(toolInput?.questions)) {
        const questions = toolInput.questions.slice(0, 4).map(q => ({
          question: String(q?.question ?? ''), header: String(q?.header ?? ''), multiSelect: !!q?.multiSelect,
          options: (Array.isArray(q?.options) ? q.options : []).slice(0, 6).map(o => ({ label: String(o?.label ?? ''), description: String(o?.description ?? '') })),
        }));
        asks.set(ask, { resolve, input: toolInput, questions });
        signal.addEventListener('abort', () => { if (asks.delete(ask)) { send('chat:unask', id, ask); resolve({ behavior: 'deny', message: 'Cancelled.' }); } }, { once: true });
        return send('chat:question', id, ask, questions);
      }
      asks.set(ask, { resolve, suggestions });
      signal.addEventListener('abort', () => { if (asks.delete(ask)) { send('chat:unask', id, ask); resolve({ behavior: 'deny', message: 'Cancelled.' }); } }, { once: true });
      send('chat:ask', id, ask, lib.toolSummary(tool, toolInput || {}), tool);
    }),
  };
  if (resume) options.resume = resume;
  else if (cont) options.continue = true;
  // npm installs claude as a .cmd on Windows, which needs cmd.exe to run, as the terminal path does
  if (claude.endsWith('.cmd')) {
    options.spawnClaudeCodeProcess = ({ command, args, cwd: dir, env, signal }) =>
      require('child_process').spawn('cmd.exe', ['/c', command, ...args], { cwd: dir, env, signal, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  }

  const q = agentSdk.query({ prompt: input(), options });
  const end = () => { done = true; wake?.(); abort.abort(); };
  chats.set(id, { push, end, interrupt: () => q.interrupt(), setMode: m => q.setPermissionMode(m), asks });
  watchCwd(id, cwd, wc);
  (async () => {
    try {
      for await (const m of q) { const items = lib.chatItems(m); if (items.length) send('chat:items', id, items); }
    } catch (err) {
      if (!abort.signal.aborted) send('chat:items', id, [{ kind: 'error', text: String(err?.message || err) }]);
    } finally {
      chats.delete(id); unwatch(id); send('chat:exit', id);
    }
  })();
  return id;
});
ipcMain.on('chat:send', (e, id, text) => { if (typeof text === 'string' && text.trim()) chats.get(id)?.push(userMessage(text)); });
ipcMain.on('chat:answer', (e, id, ask, choice) => {
  const a = chats.get(id)?.asks.get(ask);
  if (!a || !['allow', 'always', 'deny'].includes(choice)) return;
  chats.get(id).asks.delete(ask);
  a.resolve(choice === 'deny' ? { behavior: 'deny', message: 'The person declined this.' }
    : { behavior: 'allow', ...(choice === 'always' && a.suggestions ? { updatedPermissions: a.suggestions } : {}) });
});
// answers to a multiple-choice card: question text -> chosen label(s), or null when the person skipped it
ipcMain.on('chat:reply', (e, id, ask, answers) => {
  const a = chats.get(id)?.asks.get(ask);
  if (!a?.questions) return;
  chats.get(id).asks.delete(ask);
  if (!answers || typeof answers !== 'object') return a.resolve({ behavior: 'deny', message: 'The person skipped these questions. Carry on with your best judgement, or ask in plain text.' });
  const clean = {};
  for (const q of a.questions) if (typeof answers[q.question] === 'string' && answers[q.question].trim()) clean[q.question] = answers[q.question].slice(0, 2000);
  a.resolve({ behavior: 'allow', updatedInput: { ...a.input, answers: clean } });
});
ipcMain.handle('chat:stop', (e, id) => chats.get(id)?.interrupt().catch(() => {}));
// Permission rules in the current person's Claude Code settings: the same ones terminal sessions use
const settingsFile = () => path.join(configDir(), 'settings.json');
ipcMain.handle('perms:get', () => {
  const p = addons.readJson(settingsFile()).permissions || {};
  return { mode: p.defaultMode || 'default', allow: p.allow || [], ask: p.ask || [], deny: p.deny || [], file: settingsFile() };
});
ipcMain.handle('perms:set', (e, { mode, allow, ask, deny }) => {
  const s0 = addons.readJson(settingsFile());
  // a mode set elsewhere (plan, bypass) may be kept as it is, but not newly chosen here
  if (!MODES.includes(mode) && mode !== s0.permissions?.defaultMode) throw new Error('Unknown permission mode.');
  const rules = list => (Array.isArray(list) ? [...new Set(list.map(r => String(r).trim()).filter(r => r && r.length <= 300 && !/[\r\n]/.test(r)))].slice(0, 500) : []);
  const s = s0; // readJson throws on a broken file rather than replacing it
  const p = { ...s.permissions, allow: rules(allow), ask: rules(ask), deny: rules(deny) };
  if (mode === 'default') delete p.defaultMode; else p.defaultMode = mode;
  for (const k of ['allow', 'ask', 'deny']) if (!p[k].length) delete p[k];
  fs.mkdirSync(configDir(), { recursive: true });
  addons.writeJson(settingsFile(), { ...s, permissions: p });
});
ipcMain.handle('chat:mode', async (e, id, mode) => {
  if (!MODES.includes(mode)) throw new Error('Unknown permission mode.');
  await chats.get(id)?.setMode(mode);
});
ipcMain.on('chat:close', (e, id) => chats.get(id)?.end());
// Earlier messages of a session, from its transcript, so a resumed conversation shows them
ipcMain.handle('chat:history', async (e, sessionId) => {
  if (!UUID.test(sessionId || '')) return [];
  const root = claudeProjects();
  const dirs = await fs.promises.readdir(root).catch(() => []);
  for (const d of dirs) {
    const text = await fs.promises.readFile(path.join(root, d, `${sessionId}.jsonl`), 'utf8').catch(() => null);
    if (text == null) continue;
    const items = [];
    for (const line of text.split('\n')) { try { items.push(...lib.chatItems(JSON.parse(line))); } catch { /* partial line */ } }
    return items.filter(i => i.kind !== 'done' && i.kind !== 'init').slice(-300);
  }
  return [];
});
ipcMain.handle('git:branch', (e, cwd) => new Promise(resolve => {
  if (!isDir(cwd)) return resolve('');
  execFile('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, timeout: 3000, windowsHide: true }, (err, out) => resolve(err ? '' : out.trim()));
}));

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 600,
    title: 'Inarch', backgroundColor: '#161412', show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1b1816', symbolColor: '#bdb4aa', height: 44 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, webviewTag: true },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  // Electron has no default right-click menu; the terminal builds its own (and preventDefaults), this covers the rest
  win.webContents.on('context-menu', (e, p) => {
    const items = [
      p.isEditable && { role: 'cut', enabled: p.editFlags.canCut },
      (p.isEditable || p.selectionText) && { role: 'copy', enabled: p.editFlags.canCopy },
      p.isEditable && { role: 'paste', enabled: p.editFlags.canPaste },
      p.isEditable && { role: 'selectAll' },
    ].filter(Boolean);
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}

// The Chat view embeds claude.ai in a <webview>: pin it to claude.ai with no Node access, and send other links to the browser.
const validName = n => /^[\w-]{1,30}$/.test(n);
ipcMain.handle('profile:rename', (e, name) => {
  name = String(name).trim(); const old = readProfile();
  if (!old) throw new Error('The main setup can’t be renamed.');
  if (!validName(name)) throw new Error('Please use a short name with letters or numbers only, like Sam.');
  if (profileNames().includes(name)) throw new Error('Someone already has that name.');
  fs.renameSync(path.join(PROFILES, old), path.join(PROFILES, name));
  const all = readPeople(); if (all[old]) { all[name] = all[old]; delete all[old]; writePeople(all); }
  // their ~/github/<name> follows the new name, unless they picked another folder
  if (!all[name]?.githubFolder && isDir(defaultFolder(old)) && !fs.existsSync(defaultFolder(name))) fs.renameSync(defaultFolder(old), defaultFolder(name));
  fs.writeFileSync(profileFile(), JSON.stringify({ active: name }));
});
ipcMain.handle('profile:remove', async () => {
  const old = readProfile();
  if (!old || !profileNames().includes(old)) throw new Error('The main setup can’t be removed.');
  fs.rmSync(path.join(PROFILES, old), { recursive: true, force: true });
  const all = readPeople(); delete all[old]; writePeople(all); // their GitHub folder itself stays on disk
  fs.writeFileSync(profileFile(), JSON.stringify({ active: null }));
  await session.fromPartition(`persist:claude-${old}`).clearStorageData().catch(() => {});
});
app.on('web-contents-created', (e, wc) => {
  wc.on('will-attach-webview', (ev, prefs, params) => {
    delete prefs.preload; prefs.nodeIntegration = false; prefs.contextIsolation = true;
    if (!/^https:\/\/claude\.ai\//.test(params.src)) ev.preventDefault();
  });
  if (wc.getType() === 'webview') wc.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
});
if (IS_WIN) app.setAppUserModelId('local.claude-deck'); // must equal build.appId
app.whenReady().then(createWindow);
app.on('before-quit', () => { terms.forEach(t => t.kill()); chats.forEach(c => c.end()); });
app.on('window-all-closed', () => app.quit());
