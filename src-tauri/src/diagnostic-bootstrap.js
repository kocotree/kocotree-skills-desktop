;(() => {
  // Runs before the application bundle: captures failures even if React cannot boot.
  window.__authBoot = [];
  const report = (stage, details = {}) => {
    const row = { stage, details, time: new Date().toISOString() };
    window.__authBoot.push(row);
    if (window.__authBoot.length > 100) window.__authBoot.shift();
    const ipc = window.__TAURI_INTERNALS__;
    if (ipc && ipc.invoke) ipc.invoke('desktop_diagnostic', {stage, details}).catch(() => {
      window.__authBoot.push({stage:'bootstrap_ipc_failed', failedStage:stage});
      ipc.invoke('plugin:log|log', {level:4, message:JSON.stringify({stage:'bootstrap_ipc_failed',failedStage:stage}),location:'auth-bootstrap'}).catch(()=>{});
    });
  };
  window.addEventListener('error', e => report('bootstrap_error', {line:e.lineno || 0,column:e.colno || 0,resource:e.target !== window}), true);
  window.addEventListener('unhandledrejection', () => report('bootstrap_unhandled_rejection'));
  window.addEventListener('DOMContentLoaded', () => report('bootstrap_dom_ready',{readyState:document.readyState}));
  setTimeout(() => report('bootstrap_alive',{readyState:document.readyState,tauri:!!window.__TAURI_INTERNALS__}), 1000);
})();
