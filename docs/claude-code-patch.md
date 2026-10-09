# Claude Code patch

VTP sends prompts into the Anthropic Claude Code extension by editing three of
Claude Code's installed files: `extension.js`, `webview/index.js` and
`package.json`. The edits add the commands `claude-code.injectPromptVTP`,
`claude-code.submitVTP` and `claude-code.getPanelTitlesVTP`, a handler for two
new webview messages, and a helper in the webview that finds the message box
and the send button.

## One definition, two ways to apply it

The patch is defined once, in `src/integrations/claudeCode/patches.ts`.

- **The extension** applies it on activation, from `VTP: (Re-)apply Claude Code
  Patch`, and when a new Claude Code folder appears in a watched extensions
  folder.
- **The scripts in `tools/`** apply it from a terminal:
  - `node tools/patch-claude-code.js` patches. `--force` (or `-f`) rolls back to
    the latest backup first.
  - `node tools/unpatch-claude-code.js` restores the latest backup. `--list`
    lists backups, `--backup <name>` restores a given one.
  - `CLAUDE_CODE_EXT_DIR=<folder>` points either script at a specific install.

The build bundles `patches.ts` a second time as `dist/claude-code-patch.js`,
and the scripts load it from there. So the scripts need `npm run build` first,
and they patch with whatever the last build produced. The scripts must not
keep a copy of the definitions of their own. A hand-kept copy drifts. Regex
escapes such as `\s` and `\b`, written into an ordinary string or template
literal, lose their backslash, and the code that gets written into Claude Code
then differs from what the extension writes, with nothing to show it.

## What a patch run writes

- The six regex edits and the `package.json` command entries.
- A backup of the three original files under `.vtp-backups/<timestamp>/` in
  the Claude Code folder.
- A marker, `.vtp-patched.json`, holding the Claude Code version, the patch
  schema version, when it was applied, the backup folder, and hashes of the
  files before and after.

Every anchor is checked before anything is written. If any anchor matches
neither the original nor the patched shape, nothing is written: the script
exits with an error, and the extension raises one.

## The patch schema version

`PATCH_SCHEMA_VERSION` in `patches.ts` is raised whenever what the patch writes
changes. When a marker holds a lower number, the extension and the script both
roll back from the latest backup and apply the patch again.

Raising it is the only way an old patch gets replaced. Each edit counts as
applied when its own marker text is in the file, and an older version of the
same edit contains that text too. Without a higher number, an install carrying
an older patch reads as fully patched and is left alone.

## Anchors

Each edit has an anchor that matches Claude Code's unpatched file and an
applied marker that matches the patched one. An edit's status is `applied`
when the marker is found, `unapplied` when the anchor is found, and `broken`
when neither is.

- Anchors capture minified identifiers rather than naming them, because
  Claude Code's minifier renames them between releases. The webview's message
  variable is matched with `[\w$]+`, because a minified name can contain `$`,
  which `\w` does not match.
- The panel-tagging anchor accepts two shapes of the code that follows
  registering a webview: one where `<panel>.webview.onDidReceiveMessage`
  follows, and one where an object literal with `isVisible:()=><panel>.visible`
  follows. The panel variable comes from whichever is there. The anchor carries
  the `g` flag because webviews are registered in several places. A site in
  neither shape is left untagged without any error, because the anchor still
  matches at the other sites. An untagged webview is invisible to the
  conversation lock.
- Status checks reset `lastIndex` before and after testing, because a `g`
  regex otherwise starts its next test where the last one stopped and answers
  about the rest of the file.

## Matching a locked conversation

When a conversation is locked, the manager in `extension.js` sends a prompt only
to webviews whose panel title matches the locked title. The handler in the
webview then checks its own `document.title` the same way. Both sides
lower-case the two titles, strip a trailing run of `…` or `.` along with any
whitespace after it, trim, and accept the pair when they are equal or either
contains the other. A tab label is cut off with an ellipsis while the panel
title is complete, so an exact comparison would miss.

## In the webview

- The message box is chosen by score. Words such as "message", "prompt",
  "reply" and "type" in its placeholder, label or a placeholder beside it
  count most. Being a text box, being editable content, being larger, sitting
  lower on the page, and a class name like `composer` or `input` add to the
  score.
- A webview with nothing editable in it at all skips a prompt without showing
  anything. Claude Code's session list in the side bar receives the same
  broadcast as the chats. A webview that has editable elements but none it can
  use shows the red status banner.
- `window.__vtp_diag()`, run from the webview's developer tools, reports which
  element would be chosen and what else was found.

## Finding the Claude Code install

`CLAUDE_CODE_EXT_DIR` wins when it names a folder that exists. In the
extension, the folder VS Code reports for the running Claude Code comes next.
Otherwise these extension folders are searched, in this order:
`~/.antigravity-ide`, `~/.antigravity`, `~/.vscode`, `~/.vscode-insiders`,
`~/.cursor` and `~/.windsurf`, each under `extensions`. A Claude Code folder is
skipped when the root's `.obsolete` file marks it, because VS Code never loads
one marked there again. It is also skipped when it has no `extension.js`. The
highest version wins, compared number by number, so that 2.1.219 ranks above
2.1.9. A tie goes to the earlier root.

## Tests

`npm run build`, then `node --test test/claude-code-patch.test.js`. The tests
build a small fake Claude Code install in a temp folder, patch it by running
`tools/patch-claude-code.js`, and run the patched webview code.
