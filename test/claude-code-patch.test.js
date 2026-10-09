const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const PATCH_SCRIPT = path.join(__dirname, '..', 'tools', 'patch-claude-code.js');

const CLAUDE_CODE_EXTENSION_JS =
  'class Comm{send(message){}notifyToggleDictation(){this.send({type:"request",channelId:"",requestId:"",request:{type:"toggle_dictation"}})}}'
  + 'class Manager{constructor(){this.allComms=new Set}notifyToggleDictation(){for(let z of this.allComms)z.notifyToggleDictation()}open(z,c){this.allComms.add(c),z.webview.onDidReceiveMessage(function(){})}}'
  + 'function activate(ctx){ctx.subscriptions.push(E0.commands.registerCommand("claude-vscode.toggleDictation",()=>{q.notifyToggleDictation()}));}';

const CLAUDE_CODE_WEBVIEW_JS =
  'var he1=Object.create;\n'
  + 'var handler={toggleDictationSignal:{emit:function(){}},handleRequestInner:function(e){switch(e.request.type){case"toggle_dictation":this.toggleDictationSignal.emit();break;}}};\n';

const CLAUDE_CODE_PACKAGE_JSON = JSON.stringify({ name: 'claude-code', version: '2.1.300', contributes: { commands: [] } });

const QUIET_CONSOLE = { log() {}, warn() {}, error() {} };

function makeClaudeCodeInstall(t) {
  const installFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'vtp-claude-code-'));
  t.after(() => fs.rmSync(installFolder, { recursive: true, force: true }));
  fs.mkdirSync(path.join(installFolder, 'webview'));
  fs.writeFileSync(path.join(installFolder, 'extension.js'), CLAUDE_CODE_EXTENSION_JS);
  fs.writeFileSync(path.join(installFolder, 'webview', 'index.js'), CLAUDE_CODE_WEBVIEW_JS);
  fs.writeFileSync(path.join(installFolder, 'package.json'), CLAUDE_CODE_PACKAGE_JSON);
  return installFolder;
}

function patchWithScript(installFolder) {
  const run = spawnSync(process.execPath, [PATCH_SCRIPT], {
    env: { ...process.env, CLAUDE_CODE_EXT_DIR: installFolder },
    encoding: 'utf-8',
  });
  if (run.status !== 0) throw new Error(`patch script exited ${run.status}: ${run.stderr}`);
}

function readMarker(installFolder) {
  return JSON.parse(fs.readFileSync(path.join(installFolder, '.vtp-patched.json'), 'utf-8'));
}

function textarea(placeholder) {
  return {
    tagName: 'TEXTAREA',
    disabled: false,
    readOnly: false,
    className: '',
    offsetWidth: 300,
    offsetHeight: 40,
    parentElement: null,
    outerHTML: '',
    getAttribute: (name) => (name === 'placeholder' ? placeholder : null),
    hasAttribute: (name) => name === 'placeholder',
    getBoundingClientRect: () => ({ width: 300, height: 40, left: 0, top: 460, bottom: 500 }),
  };
}

function pageWith({ title, editables }) {
  const body = { children: [], appendChild(child) { this.children.push(child); } };
  return {
    title,
    body,
    querySelectorAll: (selector) => (selector === '[contenteditable]' ? [] : editables),
    getElementById: () => null,
    createElement: () => ({ style: {} }),
  };
}

function openPatchedWebview(installFolder, document) {
  const webview = {
    document,
    console: QUIET_CONSOLE,
    location: { href: 'vscode-webview://claude-code/index.html' },
    innerHeight: 600,
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  webview.window = webview;
  vm.createContext(webview);
  vm.runInContext(fs.readFileSync(path.join(installFolder, 'webview', 'index.js'), 'utf-8'), webview);
  return webview;
}

function promptsDeliveredWhenLockedTo(installFolder, { conversationTitle, lockedTitle }) {
  const webview = openPatchedWebview(installFolder, pageWith({ title: conversationTitle, editables: [] }));
  const delivered = [];
  webview.window.__vtp_inject = (text) => delivered.push(text);
  webview.handler.handleRequestInner({ request: { type: 'vtp_inject_prompt', text: 'hello', submit: false, targetTitle: lockedTitle } });
  return delivered;
}

test('a locked title cut off with three dots and a trailing space still reaches its conversation', (t) => {
  const installFolder = makeClaudeCodeInstall(t);

  patchWithScript(installFolder);

  const delivered = promptsDeliveredWhenLockedTo(installFolder, {
    conversationTitle: 'Fix the login bug for mobile',
    lockedTitle: 'Fix the login bug... ',
  });
  assert.deepEqual(delivered, ['hello']);
});

test('a locked title cut off with an ellipsis and a trailing space still reaches its conversation', (t) => {
  const installFolder = makeClaudeCodeInstall(t);

  patchWithScript(installFolder);

  const delivered = promptsDeliveredWhenLockedTo(installFolder, {
    conversationTitle: 'Fix the login bug for mobile',
    lockedTitle: 'Fix the login bug… ',
  });
  assert.deepEqual(delivered, ['hello']);
});

test('the message box whose placeholder says type is chosen over an unhinted box of the same size', (t) => {
  const installFolder = makeClaudeCodeInstall(t);
  patchWithScript(installFolder);
  const webview = openPatchedWebview(installFolder, pageWith({
    title: 'Fix the login bug',
    editables: [textarea('Notes'), textarea('Type here')],
  }));

  const diagnosis = webview.window.__vtp_diag();

  assert.equal(diagnosis.composer.placeholder, 'Type here');
});

test('a webview with nothing to type into shows no error banner when a prompt arrives', (t) => {
  const installFolder = makeClaudeCodeInstall(t);
  patchWithScript(installFolder);
  const document = pageWith({ title: 'Sessions', editables: [] });
  const webview = openPatchedWebview(installFolder, document);

  const accepted = webview.window.__vtp_inject('hello', false);

  assert.equal(accepted, false);
  assert.equal(webview.window.__vtp_lastDiag.total, 0);
  assert.deepEqual(document.body.children, []);
});

test('a patch written by the script is marked with patch schema 10', (t) => {
  const installFolder = makeClaudeCodeInstall(t);

  patchWithScript(installFolder);

  assert.equal(readMarker(installFolder).patchSchemaVersion, 10);
});

test('the script replaces a patch written at an older schema instead of calling it already patched', (t) => {
  const installFolder = makeClaudeCodeInstall(t);
  patchWithScript(installFolder);
  const markerPath = path.join(installFolder, '.vtp-patched.json');
  fs.writeFileSync(markerPath, JSON.stringify({ ...readMarker(installFolder), patchSchemaVersion: 9 }));
  fs.writeFileSync(
    path.join(installFolder, 'webview', 'index.js'),
    CLAUDE_CODE_WEBVIEW_JS + 'window.__vtp_inject = function(){}; var vtpStripMatch;\n',
  );

  patchWithScript(installFolder);

  assert.equal(readMarker(installFolder).patchSchemaVersion, 10);
  assert.deepEqual(promptsDeliveredWhenLockedTo(installFolder, {
    conversationTitle: 'Fix the login bug for mobile',
    lockedTitle: 'Fix the login bug for mobile',
  }), ['hello']);
});
