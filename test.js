// Self-check for project/session discovery: node test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const lib = require('./lib');
const addons = require('./addons');

(async () => {
  const lines = [
    '{"type":"mode","mode":"normal"}',
    '{"type":"user","cwd":"C:\\\\code\\\\app","message":{"content":"<command-name>/init</command-name>"}}',
    '{"type":"user","message":{"content":[{"type":"text","text":"fix the   login bug"}]}}',
  ];
  assert.strictEqual(lib.cwdOf(lines.join('\n')), 'C:\\code\\app');
  assert.strictEqual(lib.titleOf(lines.join('\n')), 'fix the login bug', 'falls back to first real user message');
  assert.strictEqual(lib.titleOf([...lines, '{"type":"ai-title","aiTitle":"Login fix"}'].join('\n')), 'Login fix');
  assert.strictEqual(lib.titleOf(''), 'Untitled session');

  // fake home: one Claude project, one git repo, one graphify project, one pinned folder
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-'));
  const mk = (...p) => { fs.mkdirSync(path.join(home, ...p), { recursive: true }); return path.join(home, ...p); };
  const app = mk('code', 'app');
  const claudeDir = mk('.claude', 'projects', 'enc-app');
  fs.writeFileSync(path.join(claudeDir, 's1.jsonl'), JSON.stringify({ type: 'user', cwd: app, message: { content: 'hello' } }) + '\n');
  mk('code', 'repo', '.git');
  fs.writeFileSync(path.join(home, 'code', 'repo', '.git', 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(home, 'code', 'repo', '.git', 'config'), '[core]\n\tbare = false\n[remote "origin"]\n\turl = git@github.com:Me/Site.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n');
  mk('code', 'repo', 'graphify-out');
  fs.writeFileSync(path.join(home, 'code', 'repo', 'graphify-out', 'graph.html'), '<p>g</p>');
  mk('node_modules', 'pkg', '.git'); // must be skipped
  const pinned = mk('notes');

  const ps = await lib.listProjects({ home, claudeDir: path.join(home, '.claude', 'projects'), pins: [pinned, path.join(home, 'gone')] });
  const by = n => ps.find(p => p.name === n);
  assert.strictEqual(ps.length, 3, ps.map(p => p.path).join(', '));
  assert.strictEqual(by('app').sessions, 1);
  assert.ok(by('repo').git && by('repo').hasGraph && by('repo').branch === 'main');
  assert.ok(by('notes').pinned);
  assert.strictEqual(by('repo').remote, 'me/site', 'ssh remote, folder named differently');
  const gh = ['Me/Site', 'Me/Notes', 'Me/New-Thing'].map(n => ({ nameWithOwner: n, name: n.split('/')[1] }));
  assert.deepStrictEqual(lib.missingRepos(gh, ps).map(r => r.name), ['New-Thing'], 'matched by remote, then by folder name');
  assert.deepStrictEqual((await lib.sessions(claudeDir)).map(s => s.title), ['hello']);

  // people: a person scans only their GitHub folder, and the main setup skips it
  const theirs = mk('github', 'sam', 'tool', '.git');
  fs.writeFileSync(path.join(theirs, 'HEAD'), 'ref: refs/heads/main\n');
  const none = path.join(home, 'nobody', 'projects');
  const sam = await lib.listProjects({ home, claudeDir: none, roots: [path.join(home, 'github', 'sam')] });
  assert.deepStrictEqual(sam.map(p => p.name), ['tool'], 'only their GitHub folder');
  const main = await lib.listProjects({ home, claudeDir: none, skip: [path.join(home, 'github', 'sam')] });
  assert.ok(!main.some(p => p.name === 'tool') && main.some(p => p.name === 'repo'), 'main skips their folder');
  assert.deepStrictEqual((await lib.listProjects({ home, claudeDir: none, roots: [] })).length, 0, 'no folder, no history: nothing');

  fs.rmSync(home, { recursive: true, force: true });

  // addon sync: computer A pushes to a repo folder, computer B (different home, own secret) pulls
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-addons-'));
  const [a, b, repo] = ['a', 'b', 'repo'].map(n => { fs.mkdirSync(path.join(tmp, n, '.claude', 'skills'), { recursive: true }); return path.join(tmp, n); });
  const hook = home => ({ Stop: [{ hooks: [{ type: 'command', command: `"${path.join(home, '.claude', 'x').replace(/\\/g, '\\\\')}" hook` }] }] });
  const server = (home, key) => ({ command: path.join(home, 'bin', 'srv'), args: ['--api-key', key, '--port=1'], env: { API_TOKEN: key, MODE: 'fast' } });
  addons.writeJson(path.join(a, '.claude', 'settings.json'), { enabledPlugins: { 'p@m': true }, hooks: hook(a), theme: 'dark' });
  addons.writeJson(path.join(a, '.claude.json'), { userID: 'a', mcpServers: { srv: server(a, 'SECRET-A') } });
  fs.writeFileSync(path.join(a, '.claude', 'CLAUDE.md'), '# rules');
  fs.mkdirSync(path.join(a, '.claude', 'skills', 'tool', 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(a, '.claude', 'skills', 'tool', 'SKILL.md'), 'skill');
  fs.mkdirSync(path.join(a, '.claude', 'skills', 'synced'));
  addons.writeJson(path.join(b, '.claude', 'settings.json'), { enabledPlugins: { 'mine@m': true }, theme: 'light' });
  addons.writeJson(path.join(b, '.claude.json'), { userID: 'b', mcpServers: { srv: server(b, 'SECRET-B'), local: { command: 'x' } } });

  assert.deepStrictEqual(addons.exportAddons(repo, { home: a, platform: 'test' }), { skills: 1 }, 'synced/ is Desktop\'s');
  const pushed = fs.readFileSync(path.join(repo, 'test.json'), 'utf8');
  assert.ok(!pushed.includes('SECRET-A') && !pushed.includes(a.replace(/\\/g, '\\\\')), 'no secrets or home paths in the repo');
  assert.ok(!fs.existsSync(path.join(repo, 'skills', 'tool', 'node_modules')));

  const r = addons.importAddons(repo, { home: b, platform: 'test', backup: path.join(tmp, 'backup') });
  assert.deepStrictEqual(r, { skills: 1, plugins: 1, sameOs: true, needSecrets: [] });
  const sb = addons.readJson(path.join(b, '.claude', 'settings.json')), cb = addons.readJson(path.join(b, '.claude.json'));
  assert.deepStrictEqual(sb.enabledPlugins, { 'mine@m': true, 'p@m': true }, 'plugins merge');
  assert.strictEqual(sb.theme, 'light', 'unsynced settings untouched');
  assert.deepStrictEqual(sb.hooks, hook(b), 'hook paths point at this home');
  assert.deepStrictEqual(cb.mcpServers, { srv: server(b, 'SECRET-B'), local: { command: 'x' } }, 'own secret and local-only servers kept');
  assert.strictEqual(cb.userID, 'b');
  assert.strictEqual(fs.readFileSync(path.join(b, '.claude', 'CLAUDE.md'), 'utf8'), '# rules');
  assert.strictEqual(addons.readJson(path.join(tmp, 'backup', 'settings.json')).theme, 'light', 'backed up first');

  // people.json roams with home paths swapped, replaces this computer's copy after a backup, and is skipped when the repo has none
  const pa = path.join(a, 'people.json'), pb = path.join(b, 'people.json');
  addons.writeJson(pa, { '': { pins: [path.join(a, 'x')], githubFolder: path.join(a, 'github', 'me') }, Tara: { pins: [], ignored: ['o/r'] } });
  addons.writeJson(pb, { '': { pins: ['old'] } });
  addons.exportAddons(repo, { home: a, platform: 'test', people: pa });
  assert.ok(!fs.readFileSync(path.join(repo, 'people.json'), 'utf8').includes(a.replace(/\\/g, '\\\\')), 'no home path in the repo');
  addons.importAddons(repo, { home: b, platform: 'test', backup: path.join(tmp, 'backup'), people: pb });
  assert.deepStrictEqual(addons.readJson(pb), { '': { pins: [path.join(b, 'x')], githubFolder: path.join(b, 'github', 'me') }, Tara: { pins: [], ignored: ['o/r'] } });
  assert.deepStrictEqual(addons.readJson(path.join(tmp, 'backup', 'people.json')), { '': { pins: ['old'] } }, 'old people backed up');
  addons.exportAddons(repo, { home: a, platform: 'test' });
  addons.writeJson(pb, { keep: 1 });
  addons.importAddons(repo, { home: b, platform: 'test', backup: path.join(tmp, 'backup'), people: pb });
  assert.deepStrictEqual(addons.readJson(pb), { keep: 1 }, 'a push without people leaves this computer\'s alone');

  // the main install (A) sees what another install (B) has and A lacks, and adds what it picks
  addons.writeJson(path.join(b, '.claude', 'settings.json'), { enabledPlugins: { 'new@mk': true, 'p@m': true, 'off@m': false }, extraKnownMarketplaces: { mk: { source: { source: 'github', repo: 'o/mk' } } } });
  fs.mkdirSync(path.join(b, '.claude', 'skills', 'extra'), { recursive: true });
  fs.writeFileSync(path.join(b, '.claude', 'skills', 'extra', 'SKILL.md'), 'extra');
  addons.writeJson(path.join(b, '.claude.json'), { mcpServers: { srv: server(b, 'SECRET-B'), more: server(b, 'SECRET-M') } });
  addons.reportAddons(repo, { id: 'id-b', name: 'laptop', home: b, platform: 'test' });
  assert.ok(!fs.readFileSync(path.join(repo, 'installs', 'id-b', 'test.json'), 'utf8').includes('SECRET-M'), 'reports carry no secrets');
  const miss = addons.missingAddons(repo, { home: a, platform: 'test', selfId: 'id-a' });
  assert.deepStrictEqual(miss.map(m => m.key).sort(), ['mcp:more', 'plugin:new@mk', 'skill:extra'], 'turned-off plugins and ones A has are not offered');
  assert.deepStrictEqual(miss[0].from, ['laptop']);
  assert.deepStrictEqual(addons.missingAddons(repo, { home: a, platform: 'other', selfId: 'id-a' }).map(m => m.kind).sort(), ['plugin', 'skill'], 'MCP servers only from the same OS');
  assert.deepStrictEqual(addons.missingAddons(repo, { home: b, platform: 'test', selfId: 'id-b' }), [], 'an install never offers its own addons');
  const ad = addons.adoptAddons(repo, [...miss, { kind: 'skill', name: '..', install: 'id-b' }], { home: a, platform: 'test', backup: path.join(tmp, 'backup2') });
  assert.deepStrictEqual(ad, { added: 3, needSecrets: ['more'] }, 'path tricks are skipped');
  const sa = addons.readJson(path.join(a, '.claude', 'settings.json'));
  assert.strictEqual(sa.enabledPlugins['new@mk'], true);
  assert.deepStrictEqual(sa.extraKnownMarketplaces.mk, { source: { source: 'github', repo: 'o/mk' } }, 'its marketplace comes too');
  assert.ok(fs.existsSync(path.join(a, '.claude', 'skills', 'extra', 'SKILL.md')));
  assert.strictEqual(addons.readJson(path.join(a, '.claude.json')).mcpServers.srv.env.API_TOKEN, 'SECRET-A', 'existing servers untouched');
  assert.deepStrictEqual(addons.missingAddons(repo, { home: a, platform: 'test', selfId: 'id-a' }), [], 'nothing left to offer');
  assert.deepStrictEqual(addons.installed({ home: a }).skills.sort(), ['extra', 'tool']);

  // a computer that never had the server gets placeholders, and a different OS gets no hooks or MCP servers
  fs.rmSync(path.join(b, '.claude.json'));
  assert.deepStrictEqual(addons.importAddons(repo, { home: b, platform: 'test', backup: path.join(tmp, 'backup') }).needSecrets, ['srv']);
  assert.strictEqual(addons.readJson(path.join(b, '.claude.json')).mcpServers.srv.env.API_TOKEN, addons.PLACEHOLDER);
  assert.strictEqual(addons.importAddons(repo, { home: b, platform: 'other', backup: path.join(tmp, 'backup') }).sameOs, false);
  fs.writeFileSync(path.join(b, '.claude.json'), '{broken');
  assert.throws(() => addons.importAddons(repo, { home: b, platform: 'test', backup: path.join(tmp, 'backup') }), /Can't read/, 'never overwrite a broken file');
  fs.rmSync(tmp, { recursive: true, force: true });

  // screen MCP server: handshake and tool list over stdio (no screenshot taken, so no display needed)
  const out = require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'screen-mcp.js')], {
    input: ['{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}',
      '{"jsonrpc":"2.0","method":"notifications/initialized"}', '{"jsonrpc":"2.0","id":2,"method":"tools/list"}',
      '{"jsonrpc":"2.0","id":3,"method":"nope"}', ''].join('\n'), encoding: 'utf8', timeout: 5000,
  }).trim().split('\n').map(l => JSON.parse(l));
  assert.strictEqual(out.length, 3, 'notifications get no reply');
  assert.strictEqual(out[0].result.serverInfo.name, 'inarch-screen');
  assert.deepStrictEqual(out[1].result.tools.map(t => t.name), ['screenshot']);
  assert.strictEqual(out[2].error.code, -32601);
  // the screenshot only runs when the latest typed message says "look"
  const { saysLook } = require('./screen-mcp');
  const u = c => JSON.stringify({ type: 'user', message: { content: c } });
  assert.ok(saysLook([u('hi'), u('look at my screen')].join('\n')));
  assert.ok(saysLook([u('Look'), u([{ type: 'tool_result', content: 'x' }])].join('\n')), 'tool results are not prompts');
  assert.ok(!saysLook([u('look'), u('fix the bug')].join('\n')), 'only the latest prompt counts');
  assert.ok(!saysLook(u('it looks wrong')), 'whole word only');
  assert.ok(!saysLook(''));

  // conversation view: SDK messages become the items the renderer draws
  const asst = content => ({ type: 'assistant', parent_tool_use_id: null, message: { content } });
  assert.deepStrictEqual(lib.chatItems({ type: 'system', subtype: 'init', session_id: 'abc', model: 'm' }), [{ kind: 'init', sessionId: 'abc', model: 'm' }]);
  assert.deepStrictEqual(lib.chatItems(asst([{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Done.' }])), [{ kind: 'text', text: 'Done.' }]);
  const [edit] = lib.chatItems(asst([{ type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: 'a.css', old_string: 'x', new_string: 'y' } }]));
  assert.deepStrictEqual(edit, { kind: 'tool', id: 't1', name: 'Edit', label: 'Edited', detail: 'a.css', removed: 'x', added: 'y' });
  assert.deepStrictEqual(lib.chatItems({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: [{ type: 'text', text: 'no such file' }] }] } }),
    [{ kind: 'result', id: 't1', error: true, text: 'no such file' }]);
  assert.deepStrictEqual(lib.chatItems({ type: 'user', message: { content: 'fix it' } }), [{ kind: 'user', text: 'fix it' }]);
  assert.deepStrictEqual(lib.chatItems({ type: 'user', message: { content: '<command-name>/init</command-name>' } }), [], 'command wrappers are not typed text');
  assert.deepStrictEqual(lib.chatItems({ ...asst([{ type: 'text', text: 'sub' }]), parent_tool_use_id: 't9' }), [], 'a helper agent\'s own steps stay inside its card');
  assert.deepStrictEqual(lib.chatItems({ type: 'result', subtype: 'success', result: 'Done.' }), [{ kind: 'done', error: false, text: '' }]);
  assert.strictEqual(lib.chatItems({ type: 'result', subtype: 'error_during_execution' })[0].text, '', 'a stopped turn shows no error code');
  assert.deepStrictEqual(lib.chatItems({ type: 'result', subtype: 'success', is_error: true, result: 'Usage limit reached' }), [{ kind: 'done', error: true, text: 'Usage limit reached' }]);
  assert.deepStrictEqual(lib.chatItems(null), []);
  assert.strictEqual(lib.toolSummary('mcp__inarch-screen__screenshot', {}).label, 'inarch-screen · screenshot');
  assert.ok(lib.toolSummary('Bash', { command: 'x'.repeat(900) }).detail.length <= 400);
  console.log('ok');
})().catch(e => { console.error(e); process.exit(1); });
