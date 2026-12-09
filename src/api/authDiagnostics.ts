import { invoke, isTauri } from "@tauri-apps/api/core";

const KEY = "kocotree.auth-diagnostics-v2";
const rows: unknown[] = [];
try {
  const previous = JSON.parse(localStorage.getItem(KEY) ?? "[]");
  if(Array.isArray(previous)) rows.push(...previous.slice(-250));
} catch { /* Storage may be unavailable before the app starts. */ }
let seq = 0;
const session = Date.now().toString(36);
let storageFailed = false;
export function safeError(reason: unknown): Record<string, unknown> {
  const error = reason as {name?: unknown; code?: unknown; message?: unknown};
  const message = typeof reason === "string" ? reason : typeof error?.message === "string" ? error.message : "unknown";
  // Deliberately classify messages, never persist raw errors, response bodies or stacks.
  return {name: typeof error?.name === "string" && /^[A-Za-z]+Error$/.test(error.name) ? error.name : "Error",
    code: typeof error?.code === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code) ? error.code : undefined,
    category: /fetch|network|load failed/i.test(message) ? "network" : /timeout|timed out|超时/i.test(message) ? "timeout" : /denied|not allowed|permission|权限/i.test(message) ? "permission" : /command.*not found/i.test(message) ? "command_missing" : /invalid.*arg|deserialize/i.test(message) ? "invalid_command_arguments" : "other"};
}
export function traceAuth(stage: string, details: Record<string, unknown> = {}): void {
  const row = {time: new Date().toISOString(), session, seq: ++seq, stage, details};
  rows.push(row); if (rows.length > 500) rows.shift();
  try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch { storageFailed = true; }
  if (!isTauri()) return;
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("diagnostic IPC timeout")),3000);});
  void Promise.race([invoke("desktop_diagnostic", {stage, details:{...details, session, seq:row.seq, clientTime:row.time, storageFailed}}), deadline]).finally(()=>clearTimeout(timer)).catch(reason => {
    const failure = {stage:"diagnostic_ipc_failed", failedStage:stage, error:safeError(reason)};
    rows.push(failure); if(rows.length > 500) rows.shift();
    try {localStorage.setItem(KEY, JSON.stringify(rows));} catch { storageFailed = true; }
    // Independent plugin command gives a second native logging route.
    void invoke("plugin:log|log", {level: 4, message:JSON.stringify(failure), location:"auth-diagnostics"}).catch(() => {
      console.warn("Login diagnostic IPC and fallback unavailable; use Copy diagnostics.");
    });
  });
}
export function diagnosticSnapshot(): string {
  return JSON.stringify({revision:2, storageFailed, rows, bootstrap: (window as unknown as {__authBoot?:unknown[]}).__authBoot ?? []}, null, 2);
}
export async function exportDiagnostics(): Promise<string> {
  traceAuth("export_requested");
  return invoke<string>("export_login_diagnostics", {frontend:diagnosticSnapshot()});
}
export function startAuthDiagnostics(): void {
  traceAuth("frontend_boot", {tauri:isTauri(), online:navigator.onLine, userAgent:navigator.userAgent, origin:location.origin, visibility:document.visibilityState, frontendBuild:import.meta.env.VITE_DIAGNOSTIC_BUILD ?? "local"});
  window.addEventListener("error", e => traceAuth("frontend_error", {error:safeError(e.error ?? e.message), line:e.lineno, column:e.colno, resource:e.target !== window}));
  window.addEventListener("unhandledrejection", e => traceAuth("unhandled_rejection", {error:safeError(e.reason)}));
  window.addEventListener("online", () => traceAuth("network_online"));
  window.addEventListener("offline", () => traceAuth("network_offline"));
  document.addEventListener("visibilitychange", () => traceAuth("visibility",{state:document.visibilityState}));
  setInterval(()=>traceAuth("frontend_heartbeat",{online:navigator.onLine,visibility:document.visibilityState}),30000);
}
