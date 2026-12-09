import { traceAuth, safeError } from "./authDiagnostics";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  SkillApiError,
  type SignInOptions,
  type UserDto,
} from "./contracts";
import { apiUrl, readApiData } from "./httpClient";
const CALLBACK_SCHEME = "kocotree-skills:";
const CALLBACK_HOST = "auth";
const CUSTOM_CALLBACK_PATH = "/callback";
const LOOPBACK_CALLBACK_PATH = "/auth/callback";
const SESSION_STORAGE_KEY = "kocotree.desktop.auth-session";
const LEGACY_TOKEN_STORAGE_KEY = "kocotree.desktop.session-token";
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const AUTH_STATUS_TIMEOUT_MS = 15_000;

interface ExchangeResult {
  user: UserDto;
  token: string;
  expiresAt: string;
}

interface StoredDesktopSession {
  schemaVersion: 1;
  token: string;
  expiresAt: string | null;
}

interface DesktopAuthCallback {
  callbackUrl: string;
}

interface PendingLogin {
  attemptId: string;
  authorizationUrl: string | null;
  promise: Promise<UserDto>;
  resolve: (user: UserDto) => void;
  reject: (reason: unknown) => void;
  timeoutId: number;
}

function createLoginAttemptId(): string {
  const values = new Uint32Array(4);
  globalThis.crypto.getRandomValues(values);
  return Array.from(
    values,
    (value) => value.toString(16).padStart(8, "0"),
  ).join("");
}

function sessionIsExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  const timestamp = Date.parse(expiresAt);
  return Number.isFinite(timestamp) && timestamp <= Date.now();
}

function clearStoredSession(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
  } catch {
    // WebView 禁用持久存储时仍允许当前会话继续运行。
  }
  try {
    sessionStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
  } catch {
    // 兼容无 sessionStorage 的非浏览器环境。
  }
}

function saveStoredSession(session: StoredDesktopSession): void {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    traceAuth("session_storage_saved");
    localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
  } catch {
    traceAuth("session_storage_failed");
    // 持久化失败不影响本次登录会话。
  }
  try {
    sessionStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
  } catch {
    // 兼容无 sessionStorage 的非浏览器环境。
  }
}

function readStoredSession(): StoredDesktopSession | null {
  let storedValue: string | null = null;
  try {
    storedValue = localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    // 不可用时继续尝试读取旧会话存储。
  }

  if (storedValue) {
    try {
      const parsed = JSON.parse(storedValue) as Partial<StoredDesktopSession>;
      if (
        parsed.schemaVersion === 1 &&
        typeof parsed.token === "string" &&
        parsed.token.length > 0 &&
        (typeof parsed.expiresAt === "string" || parsed.expiresAt === null)
      ) {
        const session: StoredDesktopSession = {
          schemaVersion: 1,
          token: parsed.token,
          expiresAt: parsed.expiresAt,
        };
        if (!sessionIsExpired(session.expiresAt)) return session;
      }
    } catch {
      // 损坏的会话数据按未登录处理。
    }
    clearStoredSession();
    return null;
  }

  let legacyToken: string | null = null;
  try {
    legacyToken = sessionStorage.getItem(LEGACY_TOKEN_STORAGE_KEY);
  } catch {
    // 旧会话存储不可用时按未登录处理。
  }
  if (!legacyToken) return null;

  const migratedSession: StoredDesktopSession = {
    schemaVersion: 1,
    token: legacyToken,
    expiresAt: null,
  };
  saveStoredSession(migratedSession);
  return migratedSession;
}

type DesktopAuthStage =
  | "webview_callback_received"
  | "attempt_ignored"
  | "exchange_started"
  | "exchange_succeeded"
  | "exchange_failed";

function logDesktopAuthStage(stage: DesktopAuthStage): void {
  traceAuth(stage);
}

/** Tauri 桌面端飞书 OAuth 身份适配器。 */
export class DesktopAuthApi {
  private token = readStoredSession()?.token ?? null;
  private initializePromise: Promise<void> | null = null;
  private currentUserPromise: Promise<UserDto | null> | null = null;
  private pendingLogin: PendingLogin | null = null;
  private readonly processedCodes = new Set<string>();
  private readonly cancelledAttempts = new Set<string>();
  private readonly completedAttempts = new Set<string>();

  private initialize(): Promise<void> {
    if (!isTauri()) {
      traceAuth("initialize_not_tauri");
      return Promise.resolve();
    }
    if (!this.initializePromise) {
      this.initializePromise = this.initializeDeepLinks().catch(reason => {
        traceAuth("initialize_failed", {error:safeError(reason)});
        this.initializePromise = null;
        throw reason;
      });
    }
    return this.initializePromise;
  }

  private async initializeDeepLinks(): Promise<void> {
    traceAuth("initialize_started");
    const unlisteners: Array<() => void> = [];
    try {
      traceAuth("callback_listener_registering");
      unlisteners.push(await listen<string>("desktop-auth-callback", (event) => {
        traceAuth("callback_event_entered", {source:"native", payloadType:typeof event.payload});
        void this.handleDeepLinks([event.payload]).catch(reason => traceAuth("callback_handler_failed",{error:safeError(reason)}));
      }));
      traceAuth("callback_listener_ready");
      unlisteners.push(await onOpenUrl((urls) => {
        traceAuth("callback_event_entered",{source:"deep_link", count:urls.length});
        void this.handleDeepLinks(urls).catch(reason => traceAuth("callback_handler_failed",{error:safeError(reason)}));
      }));
      traceAuth("deep_link_listener_ready");
      let probeReceived = false;
      const probe = Math.floor(Math.random() * 1_000_000);
      const stopProbe = await listen<number>("desktop-auth-diagnostic-probe", event => {
        if(event.payload === probe) { probeReceived = true; traceAuth("probe_received",{probe}); }
      });
      unlisteners.push(stopProbe);
      void invoke("probe_auth_event",{probe}).then(()=>traceAuth("probe_command_ok",{probe})).catch(reason=>traceAuth("probe_command_failed",{error:safeError(reason)}));
      setTimeout(()=>{traceAuth("probe_result",{received:probeReceived,probe});stopProbe();},5000);
      traceAuth("cold_start_callback_reading");
      const currentUrls = await getCurrent();
      traceAuth("cold_start_callback_read", {count:currentUrls?.length ?? 0});
      if (currentUrls) await this.handleDeepLinks(currentUrls);
      traceAuth("initialize_completed");
    } catch(reason) {
      for(const stop of unlisteners) stop();
      throw reason;
    }
  }

  private async handleDeepLinks(urls: string[]): Promise<void> {
    for (const rawUrl of urls) {
      traceAuth("callback_parsing",{payloadType:typeof rawUrl, pending:!!this.pendingLogin});
      const url = this.parseCallbackUrl(rawUrl);
      if (!url) {
        traceAuth("callback_rejected",{reason:"invalid_url_or_route"});
        continue;
      }

      logDesktopAuthStage("webview_callback_received");
      const attemptId = url.searchParams.get("attempt");
      traceAuth("callback_fields",{hasAttempt:!!attemptId, matchesPending:!!attemptId && attemptId===this.pendingLogin?.attemptId, hasCode:url.searchParams.has("code"), hasError:url.searchParams.has("error")});
      if (
        attemptId &&
        (this.cancelledAttempts.has(attemptId) ||
          this.completedAttempts.has(attemptId))
      ) {
        traceAuth("attempt_ignored",{cancelled:!!attemptId && this.cancelledAttempts.has(attemptId),completed:!!attemptId && this.completedAttempts.has(attemptId), mismatched:!!this.pendingLogin && attemptId!==this.pendingLogin.attemptId});
        continue;
      }
      if (
        attemptId &&
        this.pendingLogin &&
        attemptId !== this.pendingLogin.attemptId
      ) {
        traceAuth("attempt_ignored",{cancelled:!!attemptId && this.cancelledAttempts.has(attemptId),completed:!!attemptId && this.completedAttempts.has(attemptId), mismatched:!!this.pendingLogin && attemptId!==this.pendingLogin.attemptId});
        continue;
      }

      const error = url.searchParams.get("error");
      if (error) {
        traceAuth("oauth_error_callback");
        this.rejectPending(
          new SkillApiError("FEISHU_AUTH_FAILED", error),
        );
        continue;
      }

      const code = url.searchParams.get("code");
      if (!code || this.processedCodes.has(code)) {
        traceAuth("code_ignored",{missing:!code,duplicate:!!code && this.processedCodes.has(code)});
        continue;
      }
      this.processedCodes.add(code);
      const activeAttemptId =
        attemptId || this.pendingLogin?.attemptId || null;

      try {
        logDesktopAuthStage("exchange_started");
        const result = await this.exchangeCode(code);
        logDesktopAuthStage("exchange_succeeded");
        if (
          activeAttemptId &&
          (this.cancelledAttempts.has(activeAttemptId) ||
            (this.pendingLogin &&
              activeAttemptId !== this.pendingLogin.attemptId))
        ) {
          traceAuth("exchange_result_ignored",{reason:"cancelled_or_replaced_attempt"});
          continue;
        }
        traceAuth("session_applying",{pending:!!this.pendingLogin});
        this.token = result.token;
        saveStoredSession({
          schemaVersion: 1,
          token: result.token,
          expiresAt: result.expiresAt,
        });
        if (activeAttemptId) {
          this.rememberAttempt(this.completedAttempts, activeAttemptId);
        }
        this.resolvePending(result.user);
      } catch (reason) {
        traceAuth("exchange_failed",{error:safeError(reason)});
        if (
          activeAttemptId &&
          (this.cancelledAttempts.has(activeAttemptId) ||
            (this.pendingLogin &&
              activeAttemptId !== this.pendingLogin.attemptId))
        ) {
          continue;
        }
        this.rejectPending(reason);
      }
    }
  }

  private parseCallbackUrl(rawUrl: string): URL | null {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return null;
    }

    traceAuth("callback_route",{schemeMatches:url.protocol === CALLBACK_SCHEME,hostMatches:url.hostname === CALLBACK_HOST,pathMatches:url.pathname === CUSTOM_CALLBACK_PATH,hasFragment:!!url.hash,development:import.meta.env.DEV});
    const isCustomProtocol =
      url.protocol === CALLBACK_SCHEME &&
      url.hostname === CALLBACK_HOST &&
      url.pathname === CUSTOM_CALLBACK_PATH;
    const isDevelopmentLoopback =
      import.meta.env.DEV &&
      url.protocol === "http:" &&
      url.hostname === "127.0.0.1" &&
      url.pathname === LOOPBACK_CALLBACK_PATH;
    return isCustomProtocol || isDevelopmentLoopback ? url : null;
  }

  private async exchangeCode(code: string): Promise<ExchangeResult> {
    const started = performance.now();
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),30000);
    try {
      const endpoint = apiUrl("/api/auth/desktop/exchange");
      traceAuth("exchange_request",{endpoint, online:navigator.onLine, timeoutMs:30000});
      const response = await fetch(endpoint, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({code}), signal:controller.signal,
      });
      traceAuth("exchange_response",{status:response.status, type:response.type, redirected:response.redirected, contentType:response.headers.get("content-type"), elapsedMs:Math.round(performance.now()-started)});
      const result = await readApiData<ExchangeResult>(response);
      if(!result || typeof result.token !== "string" || !result.token || !result.user || typeof result.expiresAt !== "string") {
        throw new SkillApiError("INVALID_EXCHANGE_DATA","登录响应缺少会话信息");
      }
      traceAuth("exchange_payload_valid");
      return result;
    } catch(reason) {
      traceAuth("exchange_request_failed",{elapsedMs:Math.round(performance.now()-started),aborted:controller.signal.aborted,online:navigator.onLine,error:safeError(reason)});
      if(controller.signal.aborted) throw new SkillApiError("EXCHANGE_TIMEOUT","登录换码请求超时，请重试并导出诊断日志");
      throw reason;
    } finally {clearTimeout(timeout);}
  }

  private resolvePending(user: UserDto): void {
    traceAuth("login_resolving",{pending:!!this.pendingLogin});
    const pending = this.takePendingLogin();
    pending?.resolve(user);
  }

  private rejectPending(reason: unknown): void {
    traceAuth("login_rejecting",{pending:!!this.pendingLogin,error:safeError(reason)});
    const pending = this.takePendingLogin();
    pending?.reject(reason);
  }

  private cancelPending(reason: unknown): void {
    const attemptId = this.pendingLogin?.attemptId;
    if (attemptId) {
      this.rememberAttempt(this.cancelledAttempts, attemptId);
    }
    this.rejectPending(reason);
  }

  private rememberAttempt(attempts: Set<string>, attemptId: string): void {
    attempts.add(attemptId);
    if (attempts.size > 20) {
      const oldestAttempt = attempts.values().next().value;
      if (oldestAttempt) {
        attempts.delete(oldestAttempt);
      }
    }
  }

  private takePendingLogin(): PendingLogin | null {
    const pending = this.pendingLogin;
    if (!pending) return null;
    window.clearTimeout(pending.timeoutId);
    this.pendingLogin = null;
    return pending;
  }

  getCurrentUser(): Promise<UserDto | null> {
    if (!this.currentUserPromise) {
      const request = this.loadCurrentUser();
      this.currentUserPromise = request;
      const clearPendingRequest = () => {
        if (this.currentUserPromise === request) {
          this.currentUserPromise = null;
        }
      };
      void request.then(clearPendingRequest, clearPendingRequest);
    }
    return this.currentUserPromise;
  }

  private async probeNetwork(): Promise<void> {
    void invoke("diagnostic_health_check").catch(reason=>traceAuth("native_health_probe_failed",{error:safeError(reason)}));
    const started = performance.now();
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),15000);
    try {
      const response = await fetch(apiUrl("/health"),{signal:controller.signal,cache:"no-store"});
      traceAuth("webview_health_result",{status:response.status,elapsedMs:Math.round(performance.now()-started)});
    } catch(reason) {traceAuth("webview_health_failed",{error:safeError(reason),elapsedMs:Math.round(performance.now()-started),aborted:controller.signal.aborted});}
    finally {clearTimeout(timeout);}
  }

  private async loadCurrentUser(): Promise<UserDto | null> {
    traceAuth("current_user_started",{hasToken:!!this.token});
    const initialization = this.initialize();
    if (!this.token) {
      await initialization;
      if (!this.token) {traceAuth("current_user_no_session");return null;}
    }
    const token = this.token;
    if (!token) return null;

    const controller = new AbortController();
    const timeoutId = globalThis.setTimeout(
      () => controller.abort(),
      AUTH_STATUS_TIMEOUT_MS,
    );
    let response: Response;
    try {
      const responsePromise = fetch(apiUrl("/api/users/me"), {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      });
      [, response] = await Promise.all([
        initialization,
        responsePromise,
      ]);
    } catch (reason) {
      traceAuth("current_user_failed",{error:safeError(reason),aborted:controller.signal.aborted});
      if (controller.signal.aborted) {
        throw new SkillApiError(
          "REQUEST_TIMEOUT",
          "登录状态加载超时，请稍后重试",
        );
      }
      throw reason;
    } finally {
      globalThis.clearTimeout(timeoutId);
    }
    traceAuth("current_user_response",{status:response.status});
    if (response.status === 401) {
      this.clearToken();
      return null;
    }
    return readApiData<UserDto>(response);
  }

  async signIn(options: SignInOptions = {}): Promise<UserDto> {
    traceAuth("login_started",{existingPending:!!this.pendingLogin,openBrowser:options.openBrowser!==false});
    if (!isTauri()) {
      throw new SkillApiError(
        "DESKTOP_RUNTIME_REQUIRED",
        "真实飞书登录仅支持 Kocotree Skills 桌面客户端",
      );
    }
    if (this.pendingLogin) {
      if (this.pendingLogin.authorizationUrl) {
        options.onAuthorizationUrl?.(this.pendingLogin.authorizationUrl);
      }
      return this.pendingLogin.promise;
    }

    void this.probeNetwork();
    const attemptId = createLoginAttemptId();
    let resolveLogin!: (user: UserDto) => void;
    let rejectLogin!: (reason: unknown) => void;
    const promise = new Promise<UserDto>((resolve, reject) => {
      resolveLogin = resolve;
      rejectLogin = reject;
    });
    const timeoutId = window.setTimeout(() => {
      traceAuth("authorization_timeout");
      this.cancelPending(
        new SkillApiError(
          "FEISHU_AUTH_TIMEOUT",
          "飞书授权已超时（5 分钟），请重新登录",
        ),
      );
    }, LOGIN_TIMEOUT_MS);
    this.pendingLogin = {
      attemptId,
      authorizationUrl: null,
      promise,
      resolve: resolveLogin,
      reject: rejectLogin,
      timeoutId,
    };

    try {
      traceAuth("login_waiting_for_initialize");
      await this.initialize();
      traceAuth("login_initialize_ready");
      if (this.pendingLogin?.attemptId !== attemptId) {
        return promise;
      }
      const loginUrl = new URL(apiUrl("/api/auth/feishu/login"));
      if (import.meta.env.DEV) {
        const callback = await invoke<DesktopAuthCallback>(
          "begin_desktop_auth_callback",
        );
        loginUrl.searchParams.set(
          "desktopCallbackUrl",
          callback.callbackUrl,
        );
      }
      loginUrl.searchParams.set("desktopAttemptId", attemptId);
      const authorizationUrl = loginUrl.toString();
      traceAuth("authorization_url_ready",{origin:loginUrl.origin,path:loginUrl.pathname});
      if (this.pendingLogin?.attemptId !== attemptId) {
        return promise;
      }
      this.pendingLogin.authorizationUrl = authorizationUrl;
      options.onAuthorizationUrl?.(authorizationUrl);
      if (options.openBrowser !== false) {
        traceAuth("browser_open_started");
        await openUrl(authorizationUrl);
        traceAuth("browser_open_completed");
      }
    } catch (reason) {
      this.rejectPending(reason);
    }
    return promise;
  }

  cancelSignIn(): void {
    traceAuth("login_cancelled");
    this.cancelPending(
      new SkillApiError("FEISHU_AUTH_CANCELLED", "已取消飞书登录"),
    );
  }

  async signOut(): Promise<void> {
    await this.initialize();
    const token = this.token;
    try {
      if (token) {
        const response = await fetch(apiUrl("/api/auth/logout"), {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        if (!response.ok && response.status !== 401) {
          await readApiData<Record<string, never>>(response);
        }
      }
    } finally {
      this.clearToken();
    }
  }

  getAccessToken(): string | null {
    return this.token;
  }

  invalidateSession(): void {
    this.clearToken();
  }

  private clearToken(): void {
    this.token = null;
    clearStoredSession();
  }
}
