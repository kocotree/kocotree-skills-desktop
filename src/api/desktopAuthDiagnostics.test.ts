import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(()=>({invoke:vi.fn(), listeners:new Map<string,(e:{payload:unknown})=>void>(), open:vi.fn()}));
vi.mock("@tauri-apps/api/core",()=>({isTauri:()=>true,invoke:mocks.invoke}));
vi.mock("@tauri-apps/api/event",()=>({listen:vi.fn(async (name:string,cb:(e:{payload:unknown})=>void)=>{mocks.listeners.set(name,cb);return ()=>mocks.listeners.delete(name);})}));
vi.mock("@tauri-apps/plugin-deep-link",()=>({getCurrent:async()=>null,onOpenUrl:async()=>()=>{}}));
vi.mock("@tauri-apps/plugin-opener",()=>({openUrl:mocks.open}));
import { listen } from "@tauri-apps/api/event";
import { DesktopAuthApi } from "./desktopAuthApi";
import { safeError, traceAuth, diagnosticSnapshot } from "./authDiagnostics";

function storage() {const data = new Map<string,string>();return {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>data.set(k,v),removeItem:(k:string)=>data.delete(k)};}
beforeEach(()=>{
  vi.useFakeTimers(); mocks.listeners.clear(); mocks.invoke.mockReset();
  mocks.invoke.mockImplementation(async(name:string)=> name==="begin_desktop_auth_callback" ? {callbackUrl:"http://127.0.0.1:12345/auth/callback"} : undefined);
  vi.stubGlobal("window",{setTimeout,clearTimeout});
  vi.stubGlobal("localStorage",storage());vi.stubGlobal("sessionStorage",storage());
  vi.stubGlobal("navigator",{onLine:true});
  vi.stubGlobal("fetch",vi.fn(async(url:string)=>new Response(JSON.stringify(url.endsWith("/health")?{ok:true}:{code:0,msg:"ok",data:{user:{id:"user",name:"test"},token:"PRIVATE_TOKEN_123",expiresAt:"2030-01-01T00:00:00Z"}}),{status:200,headers:{"content-type":"application/json"}})));
});
afterEach(()=>{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();});

async function begin() {
 const api = new DesktopAuthApi(); await api.getCurrentUser();
 let url=""; const promise=api.signIn({openBrowser:false,onAuthorizationUrl:value=>{url=value;}});
 await vi.waitFor(()=>expect(url).not.toBe(""));
 return {api,promise,attempt:new URL(url).searchParams.get("desktopAttemptId")};
}
function callback(url:string) {mocks.listeners.get("desktop-auth-callback")!({payload:url});}
const stages=()=>mocks.invoke.mock.calls.filter(c=>c[0]==="desktop_diagnostic").map(c=>c[1].stage);

describe("login diagnostics",()=>{
 it("records native-to-frontend login through exchange without logging credentials",async()=>{
  const {promise,attempt}=await begin();
  callback(`kocotree-skills://auth/callback?code=PRIVATE_CODE_123&attempt=${attempt}`);
  await expect(promise).resolves.toMatchObject({id:"user"});
  expect(stages()).toEqual(expect.arrayContaining(["callback_listener_ready","callback_event_entered","exchange_response","exchange_payload_valid","login_resolving"]));
  const logged=JSON.stringify(mocks.invoke.mock.calls);
  expect(logged).not.toContain("PRIVATE_CODE_123");expect(logged).not.toContain("PRIVATE_TOKEN_123");expect(logged).not.toContain(attempt);
 });
 it("distinguishes mismatched attempts and duplicate callbacks without a second exchange",async()=>{
  const {promise,attempt}=await begin();
  callback("kocotree-skills://auth/callback?code=stale&attempt=wrong");
  const url=`kocotree-skills://auth/callback?code=valid&attempt=${attempt}`;
  callback(url); await promise;callback(url);
  expect(stages()).toContain("attempt_ignored");
  expect(vi.mocked(fetch).mock.calls.filter(c=>String(c[0]).includes("/exchange"))).toHaveLength(1);
 });
 it("ends a stalled exchange and records the timeout",async()=>{
  const {promise,attempt}=await begin();
  const rejection=expect(promise).rejects.toMatchObject({code:"EXCHANGE_TIMEOUT"});
  vi.mocked(fetch).mockImplementation((_url,init)=>new Promise((_resolve,reject)=>init?.signal?.addEventListener("abort",()=>reject(new DOMException("aborted","AbortError")))));
  callback(`kocotree-skills://auth/callback?code=secret&attempt=${attempt}`);
  await vi.advanceTimersByTimeAsync(30001); await rejection;
  expect(stages()).toContain("exchange_request_failed");
 });
 it("retains IPC failures locally and uses the independent log plugin",async()=>{
  mocks.invoke.mockImplementation(async(name:string)=>{if(name==="desktop_diagnostic")throw new Error("command not found secret=PRIVATE");});
  traceAuth("test_stage"); await vi.advanceTimersByTimeAsync(1);
  expect(mocks.invoke).toHaveBeenCalledWith("plugin:log|log",expect.objectContaining({level:4}));
  expect(diagnosticSnapshot()).toContain("diagnostic_ipc_failed");
  expect(diagnosticSnapshot()).not.toContain("PRIVATE");
 });
 it("records listener registration failure and permits a clean retry",async()=>{
  vi.mocked(listen).mockRejectedValueOnce(new Error("event listen permission denied"));
  const api = new DesktopAuthApi();
  await expect(api.getCurrentUser()).rejects.toThrow("permission denied");
  expect(stages()).toContain("initialize_failed");
  await expect(api.getCurrentUser()).resolves.toBeNull();
  expect(stages()).toContain("initialize_completed");
 });
 it("records a diagnostic command that never responds",async()=>{
  mocks.invoke.mockImplementation((name:string)=>name==="desktop_diagnostic"?new Promise(()=>{}):Promise.resolve());
  traceAuth("hung_log_command");
  await vi.advanceTimersByTimeAsync(3001);
  expect(mocks.invoke).toHaveBeenCalledWith("plugin:log|log",expect.objectContaining({message:expect.stringContaining("timeout")}));
 });
 it("never includes raw URLs, tokens, server messages or stacks in error diagnostics",()=>{
  const e=Object.assign(new Error("https://example.com?code=SECRET&token=PRIVATE Bearer JWT"),{code:"HTTP_403"});
  expect(safeError(e)).toMatchObject({code:"HTTP_403"});
  expect(JSON.stringify(safeError(e))).not.toMatch(/SECRET|PRIVATE|JWT|example/);
 });
});
