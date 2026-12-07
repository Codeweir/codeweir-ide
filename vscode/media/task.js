// The Task view's only script, loaded under the page's nonce. It puts each
// render in place (the extension escapes every server string before it
// sends one) and turns clicks on buttons and links into messages; the
// extension decides what they do.
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const root = document.getElementById('root');

  window.addEventListener('message', function (event) {
    const m = event.data;
    if (m && m.type === 'render' && typeof m.html === 'string') root.innerHTML = m.html;
  });

  document.addEventListener('click', function (event) {
    const target = event.target instanceof Element ? event.target.closest('[data-command], [data-href]') : null;
    if (!target) return;
    event.preventDefault();
    if (target.hasAttribute('data-command')) {
      if (target.disabled) return;
      vscode.postMessage({ type: 'command', command: target.getAttribute('data-command'), task: target.getAttribute('data-task') });
    } else {
      vscode.postMessage({ type: 'open', url: target.getAttribute('data-href') });
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
