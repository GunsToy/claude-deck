# Graph Report - claude-deck  (2026-12-09)

## Corpus Check
- 9 files · ~21,313 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 2 file(s) not represented in the graph (top: (none) 1, .css 1)

## Summary
- 357 nodes · 653 edges · 17 communities (15 shown, 2 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 38 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `8023a87b`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- renderer.js
- Package Dependencies
- Inarch App Overview
- Main Process Repo Sync
- Project and Session Discovery
- Electron Builder Config
- Addons Export and Import
- esc
- GitHub Updates Dialog
- Titlebar
- openTerm
- applyLook
- show
- addItem
- scripts
- activeTerm
- xterm.js + fit/web-links/search addons

## God Nodes (most connected - your core abstractions)
1. `Inarch` - 24 edges
2. `esc()` - 21 edges
3. `openTerm()` - 17 edges
4. `build` - 14 edges
5. `show()` - 13 edges
6. `openConvo()` - 13 edges
7. `exportAddons()` - 9 edges
8. `listProjects()` - 9 edges
9. `readProfile()` - 9 edges
10. `importAddons()` - 8 edges

## Surprising Connections (you probably didn't know these)
- `electron@^45.0.0` --declares--> `Electron`  [EXTRACTED]
  claude-deck/package.json → README.md
- `Inarch main window (index.html)` --implements--> `Inarch`  [INFERRED]
  index.html → claude-deck/README.md
- `Inarch` --references--> `Electron`  [EXTRACTED]
  claude-deck/README.md → README.md
- `Inarch` --references--> `graphify graph and report`  [EXTRACTED]
  claude-deck/README.md → README.md
- `Inarch` --implements--> `Plan Usage Bars`  [EXTRACTED]
  claude-deck/README.md → README.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **gh-backed GitHub sync features** — readme_github_cli, readme_github_repo_sync, readme_addons, readme_claude_deck_sync_repo [INFERRED 0.85]
- **Release pipeline: build, publish, auto-update** — readme_release_process, readme_proxmox_win11_vm, readme_installers, readme_github_releases, readme_updates [INFERRED 0.85]
- **Terminal session UI stack** — index_terms_view, index_find_bar, index_xterm, renderer, index_titlebar [INFERRED 0.85]

## Communities (17 total, 2 thin omitted)

### Community 0 - "renderer.js"
Cohesion: 0.07
Nodes (26): marked (Markdown renderer), Preview pane (generated file picker), addonMissing, cachedUsage(), checkGithub(), checkUpdates(), claudeChats, ghRow() (+18 more)

### Community 1 - "Package Dependencies"
Cohesion: 0.05
Nodes (54): author, dependencies, @anthropic-ai/claude-agent-sdk@^0.3.337, electron-updater@^6.8.11, @fontsource/dm-mono@^5.3.1, @fontsource/geist-mono@^5.3.0, @fontsource/ibm-plex-mono@^5.3.2, @fontsource/marcellus@^5.3.1 (+46 more)

### Community 2 - "Inarch App Overview"
Cohesion: 0.05
Nodes (38): Sync addons dialog (#addonDialog), Content-Security-Policy (self-only scripts), Home view (composer, quick actions, recent sessions, project cards), Inarch main window (index.html), Project view (actions, composer, tabs), Sidebar (new session, search, project list, footer), Update progress box (#updateBox), Usage meter (#usage) (+30 more)

### Community 3 - "Main Process Repo Sync"
Cohesion: 0.07
Nodes (45): addonOpts(), chats, CLAUDE_PROJECTS, claudeProjects(), commitPush(), configDir(), defaultFolder(), folderOf() (+37 more)

### Community 4 - "Project and Session Discovery"
Cohesion: 0.10
Nodes (26): blockText(), chatItems(), cwdOf(), exists(), findClaude(), gitBranch(), gitRemote(), jsonlFiles() (+18 more)

### Community 5 - "Electron Builder Config"
Cohesion: 0.06
Nodes (32): artifactName, build, appId, appImage, asarUnpack, deb, directories, files (+24 more)

### Community 6 - "Addons Export and Import"
Cohesion: 0.24
Nodes (21): adoptAddons(), copyFile(), copySkill(), detokenize(), exportAddons(), homeForms(), importAddons(), installed() (+13 more)

### Community 7 - "esc"
Cohesion: 0.20
Nodes (16): addonButtons(), addonRefresh(), addonRun(), checkAddons(), errText(), esc(), goClaude(), loadProfiles() (+8 more)

### Community 10 - "openTerm"
Cohesion: 0.24
Nodes (15): closeTerm(), endSession(), nameOf(), openConvo(), openTerm(), paintHead(), register(), renderPreview() (+7 more)

### Community 11 - "applyLook"
Cohesion: 0.20
Nodes (14): applyLook(), findOpts(), isLight(), isSlate(), look(), monoFont(), monoReady(), refreshTermFont() (+6 more)

### Community 12 - "show"
Cohesion: 0.32
Nodes (12): addFolder(), ago(), avatar(), hue(), load(), projectOf(), renderHome(), renderProject() (+4 more)

### Community 13 - "addItem"
Cohesion: 0.29
Nodes (7): addItem(), answer(), diffLines(), finishQuestion(), nearBottom(), setStatus(), toBottom()

### Community 14 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, dist, release, start, test

### Community 15 - "activeTerm"
Cohesion: 0.67
Nodes (4): activeTerm(), closeFind(), find(), openFind()

### Community 16 - "xterm.js + fit/web-links/search addons"
Cohesion: 0.67
Nodes (3): Find-in-terminal bar, Terminals view (#terms), xterm.js + fit/web-links/search addons

## Knowledge Gaps
- **14 isolated node(s):** `Find-in-terminal bar`, `Preview pane (generated file picker)`, `Terminals view (#terms)`, `Proxmox Win11 Build VM (VM 111)`, `Content-Security-Policy (self-only scripts)` (+9 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 111 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Inarch` connect `Inarch App Overview` to `Package Dependencies`?**
  _High betweenness centrality (0.543) - this node is a cross-community bridge._
- **What connects `Find-in-terminal bar`, `Preview pane (generated file picker)`, `Terminals view (#terms)` to the rest of the system?**
  _14 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `renderer.js` be split into smaller, more focused modules?**
  _Cohesion score 0.07258064516129033 - nodes in this community are weakly interconnected._
- **Why does `Electron` connect `Package Dependencies` to `Inarch App Overview`, `Main Process Repo Sync`?**
  _High betweenness centrality (0.499) - this node is a cross-community bridge._
- **Should `Package Dependencies` be split into smaller, more focused modules?**
  _Cohesion score 0.05064935064935065 - nodes in this community are weakly interconnected._
- **Why does `Inarch main window (index.html)` connect `Inarch App Overview` to `renderer.js`?**
  _High betweenness centrality (0.413) - this node is a cross-community bridge._
- **Should `Inarch App Overview` be split into smaller, more focused modules?**
  _Cohesion score 0.05454545454545454 - nodes in this community are weakly interconnected._