# Inarch

(Formerly Claude Deck.)

A desktop app for Claude Code that runs on Windows and Linux. It lists every project on your machine and lets you start or resume Claude sessions in real terminal tabs. If a project has a graphify graph and report, you can open them inside the app too.

Projects come from four places: folders you've run Claude Code in (`~/.claude/projects`), git repos and `graphify-out/` folders up to 3 levels below your home folder, and any folders you add with **+**.

## Download

Get the latest installer from [Releases](https://github.com/GunsToy/claude-deck/releases/latest):

- **Windows:** `Inarch-Setup-<version>.exe`. It isn't code-signed, so Windows SmartScreen asks first: choose **More info → Run anyway**.
- **Linux:** `Inarch-<version>.AppImage`: make it executable (`chmod +x`) and run it. Or install a package: `sudo apt install ./Inarch-<version>.deb` (Debian, Ubuntu), `sudo dnf install ./Inarch-<version>.rpm` (Fedora) or `sudo pacman -U ./Inarch-<version>.pacman` (Arch).

You'll need [Claude Code](https://claude.com/claude-code) installed to start sessions.

## REA

**Set up REA** on the home screen runs `npx rea-agents setup` in a terminal tab, which installs [REA](https://github.com/morluto/rea) (Reverse Engineer Anything) for Claude Code. On a project, **Reverse engineer…** asks you to pick an app or binary, then starts a Claude session in that project that uses REA on it.

## Screen

Every Claude session started from Inarch gets a read-only `screenshot` tool (MCP server `inarch-screen`). It captures all monitors and can't click or type. It only works when your latest message contains the word **look** (for example "look at my screen"). In any other message, a hook blocks it. On Linux it uses the desktop's screenshot portal and Python's GObject bindings, which GNOME and KDE desktops ship with. On Windows it uses PowerShell.

## People and Chat

The dropdown at the top of the sidebar picks who is using Claude. **Me (main)** is your normal `~/.claude` setup. **+** adds a person, and the pencil and bin rename or remove them. Each person is a separate Claude Code config folder in `~/.claude-profiles/<name>` with their own history, settings, `CLAUDE.md`, plugins and login, all on the same Claude account. Sessions already open keep the person they started with. Removing someone deletes their folder.

The **Chat | Projects** switch picks between the claude.ai chat app (embedded, with a separate sign-in for each person) and Claude Code. Google sign-in is often refused inside embedded apps, so use the emailed sign-in link. In Chat, Inarch's sidebar switches to your claude.ai chats (with **New chat**, search and **All chats…**) and claude.ai's own sidebar is hidden, so there's one sidebar at a time. Renaming a person signs them out of Chat.

## Conversation view

Claude sessions open as a conversation: Claude's replies, the files it reads and edits (with a small diff), the commands it runs and their output as tidy cards, an **Allow / Always allow / Deny** card when it needs permission, and a card to pick answers when Claude asks you multiple-choice questions. The tab and the bar above the session show **Working**, **Needs you** or **Done**. **Stop** ends the current turn. The picker in that bar sets how much Claude may do without asking, as Shift+Tab does in the terminal: **Ask first** (your usual settings), **Allow file edits**, or **Auto**, where Claude Code checks each action itself and only asks about risky ones. New sessions start in the mode set under **Settings → Permissions**.

**Settings → Permissions** edits the current person's Claude Code permission rules: where sessions start (Ask first, Allow file edits or Auto), ready-made **Common rules** to tick (such as letting Claude look at git and run tests, asking before it pushes, and blocking it from reading `.env` files), and your own **Always allowed**, **Always ask** and **Never allowed** rules such as `Bash(npm test:*)` or `WebFetch(domain:github.com)`. They're saved in that person's Claude Code `settings.json`, so terminal sessions follow them too.

The **Conversation | Terminal** switch in that bar moves the same session to the real Claude Code terminal and back, when Claude isn't mid-turn. Use the terminal for interactive commands such as `/login`, `/config` or `/theme`. Shells always open as terminals. Inarch drives Claude Code through the [Agent SDK](https://code.claude.com/docs/en/agent-sdk) with your installed `claude`, so conversations use the same login, settings, `CLAUDE.md`, plugins and MCP servers as terminal sessions.

## Look

**Settings** (next to **Refresh** at the bottom of the sidebar) picks the theme: **Inarch** (the default) or **Dataslate**, green phosphor text on black with brass trim, scanlines and gothic headings. With Inarch you also pick light or dark mode and the fonts: **Poodle House** (Marcellus and Figtree, the default), **Editorial** (Fraunces and DM Sans) or **Mechanicus** (Grenze Gotisch, Oxanium and VT323). The fonts ship inside the app, so nothing is loaded from the web. The panel button next to the logo collapses the sidebar to a strip of project icons. Inarch remembers all three. Claude Code chooses its own colours inside a session, so run `/theme` in a session to match light or dark mode.

## Usage and updates

The bars at the bottom of the sidebar show your Claude plan usage: the 5-hour session window and the week, with when each resets. They use Claude Code's login; when you are signed out, a **Log in to Claude** button takes their place and opens a session that runs `/login`. They refresh every 5 minutes and when you click **Refresh**.

**Check for updates** in **Settings** checks this repo's GitHub Releases for a newer version, downloads it with a progress bar, installs it and restarts. Installed copies don't need the source code, build tools or a GitHub login.

## New and changed projects on GitHub

When Inarch opens, it asks the GitHub CLI (`gh`, signed in with `gh auth login`) for your repositories and fetches every local GitHub repo. If a repository isn't on this computer yet, it offers to clone it into your home folder; if a local copy is behind GitHub, it offers to pull it (fast-forward only, so local changes are never overwritten). **Don't ask again** stops it offering those ones. Without `gh` it skips the new-repository check.

If pulling fails, or you want a project to match GitHub exactly, tick **Overwrite my local files with GitHub's version** and confirm. Uncommitted edits are saved in a git stash named `Inarch overwrite …` and local commits on a branch named `inarch-backup-…`; files git doesn't track are left alone.

## Addons

**Sync…** under Addons in **Settings** syncs your Claude Code plugins and marketplaces, skills (`~/.claude/skills`), MCP servers, hooks, global `CLAUDE.md` and your people (pins, ignored repos, GitHub folders) between computers. It keeps them in a private `claude-deck-sync` repo on the GitHub account `gh` is signed in to, created on your first push.

- **Push** copies this computer's addons to GitHub. **Pull** copies them from GitHub to this computer: plugins and MCP servers are merged in, while `CLAUDE.md`, hooks and skills with the same name are replaced. The old files are backed up first.
- **Make this the main install** marks your best-set-up computer as the hub. After that, only it can push, so a half-set-up computer can't overwrite the good config.
- MCP secrets (env vars, headers and flags named like key, token, secret or password) are never uploaded. A pull keeps each computer's own values; a server that's new to a computer gets `<set on this computer>` placeholders to fill in.
- Hooks and MCP servers run OS-specific commands, so they only sync between installs on the same OS. Paths under your home folder are rewritten for each computer.
- Once there is a main install, every other computer that has used sync reports its plugins, skills and MCP servers to the repo when Inarch starts (secrets stripped the same way). When the main install starts, it lists the ones it doesn't have, with which computer has them. Tick what to add, then **Push** to share them everywhere. **Don't ask again** stops it offering those ones. MCP servers are only offered from computers on the same OS.
- **Installed…** under Addons in **Settings** lists the plugins, skills, MCP servers, marketplaces and hooks on this computer.

## Versions

The version next to the name is `major.minor` from `package.json` plus the number of commits, so every push to GitHub builds as a new version. Change `major.minor` in `package.json` by hand when you want a bigger jump.

## Run

```
npm install
npm start
```

On Windows, `npm start` needs the [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist) the first time, when Electron unpacks itself. Most PCs already have it. The installer from Releases doesn't need it.

## Release a new version

```
npm run release
```

Run it on the Linux PC from a clean `main`. It pushes `main`, builds the Linux AppImage here and the Windows installer in the Win11 VM on Proxmox, and publishes both to the GitHub Release `v<version>`. Every installed copy then sees the update.

What it needs:

- `gh` signed in, and `ssh pve` reaching the Proxmox host as root.
- VM 111 with the QEMU guest agent running.
- Portable Node and MinGit unpacked in the VM's `C:\build`.

Override the defaults with `PVE`, `VMID`, `PVE_IP`, `PORT`, `WIN_NODE` and `WIN_GIT`.

The Windows installer (`Inarch-Setup-<version>.exe`) installs on any 64-bit Windows 10 or 11 PC without Node or Git. It isn't code-signed, so the first install shows SmartScreen's "Windows protected your PC": choose **More info → Run anyway**.

## Build an installer

Build on the operating system you're targeting, because the terminal library includes a native module for each platform.

```
npm run dist        # Windows: dist/Inarch-Setup-<version>.exe + portable exe
                    # Linux:   dist/*.AppImage + .deb + .rpm + .pacman (needs: apt install rpm libarchive-tools zstd ruby, gem install fpm)
```

## Shortcuts

| Keys | Action |
|---|---|
| Ctrl+Shift+T | New session |
| Ctrl+Shift+W | Close the current terminal tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Switch terminal tabs |
| Ctrl+Shift+F | Find in the current terminal (Enter / Shift+Enter for next / previous, Esc to close) |
| Ctrl+Shift+C | Copy the selection |
| Ctrl+V | Paste |
| Right-click | Copy / Paste menu (select text first to copy it; in a Claude session, selecting already copies) |

`npm test` runs the self-check for project and session discovery.
