# 登录诊断版 D2

此分支基于 v0.2.8，保留诊断包的手动安装方式。构建版本在登录窗口显示 D2 和提交编号；版本号仍为 0.2.8。

## 同事操作

1. 完全退出旧客户端，安装本次 Windows 构建的 EXE。
2. 打开登录窗口，确认可见“登录诊断版 D2”和构建编号。
3. 登录一次；如果仍在等待，保留界面约 35 秒，让事件自检、网络检查和心跳完成。
4. 点击“导出诊断到桌面”，将桌面上 Kocotree-login-diagnostics-时间戳 文件夹压缩后发送。
5. 如导出失败，点击“复制诊断（备用）”并粘贴为文本，同时提供下面目录里的 login-diagnostics 文件。

自动日志目录：`%LOCALAPPDATA%\cn.kocotree.skills.desktop\logs`

- `login-diagnostics.jsonl`：当前结构化诊断记录。
- `login-diagnostics.previous.jsonl`：超过约 2 MB 时保留的上一份记录。
- 前端另存最近 500 条已脱敏记录到本机 WebView localStorage；下一次启动保留最多 250 条旧记录。
- 桌面导出同时包含上述原生记录和前端缓存（包括备用通道故障）。导出不会包含可能记录了授权码的旧版普通日志。

## 覆盖范围

| 阶段 | 关键日志 |
| --- | --- |
| 原生启动、安装路径、版本、WebView 版本 | native_startup |
| Windows 协议关联路径、是否与运行路径一致 | windows_protocol_handler |
| 页面加载、页面主脚本未启动前的异常 | native_page_load / bootstrap_* |
| 页面构建编号、网络、可见性 | frontend_boot / network_* / visibility |
| 原生和页面是否仍运行 | native_watchdog / frontend_heartbeat |
| 事件监听注册及失败 | callback_listener_* / deep_link_listener_ready / initialize_failed |
| 原生到页面的独立事件自检 | probe_emit / probe_received / probe_result |
| 新实例参数数量、回调投递、回调入口 | native_instance_received / native_callback_emitted / callback_event_entered |
| 地址校验、缺少 code、重复回调、取消/不匹配登录 | callback_route / callback_fields / callback_rejected / code_ignored / attempt_ignored |
| 打开浏览器、授权超时 | browser_open_* / authorization_timeout |
| 页面及原生健康检查、耗时、网络失败分类 | webview_health_* / native_health_result |
| 换码请求、HTTP 状态、耗时、格式校验、超时 | exchange_* |
| 本机会话存储、登录 Promise 完成、界面接受结果 | session_* / login_resolving / ui_login_* |
| 日志 IPC 失败、超时、备用通道 | diagnostic_ipc_failed / bootstrap_ipc_failed |

前端日志 IPC 最多等待 3 秒，失败后记录本机缓存并调用独立 log 插件。独立事件自检等待 5 秒。健康检查超时为 15 秒。换码请求与响应读取总超时为 30 秒。授权总超时仍为 5 分钟。

日志用 UTC 时间或 UTC epoch 秒记录，页面记录另带 session 和 seq，用于识别不同页面运行与顺序。原生日志带 PID 和构建提交编号。

不记录授权码、token、完整回调 URL、请求/响应正文、用户姓名或原始错误堆栈。错误记录类别和安全的业务错误码。安装路径、WebView/浏览器版本属于诊断环境信息，会保留。

## 验证

新增自动测试覆盖：正常回调换码、不匹配及重复回调、换码超时、监听注册失败及重试、日志命令失败及超时、敏感信息不进入诊断。

Mac 独立应用标识的实际启动验证覆盖：启动记录落盘、前端启动、监听注册、原生事件自检往返、两端健康检查。

Windows 安装与故障机器复现仍需设备验证。D2 提供更完整证据，不保证一次日志即可覆盖操作系统外部或服务端的所有原因。
