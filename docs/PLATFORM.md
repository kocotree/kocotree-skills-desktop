# skills-api 迁至 kocotree-01

本次只迁移 API 和 PostgreSQL。沿用现有域名、飞书应用、Token 签名密钥和阿里云 OSS。保留旧服务器用于回退。迁移期间冻结 `v*` 标签发布，避免原工作流更新旧服务器。

## 首次上线前

1. 确认运维已开通 `/opt/apps/skills-api/`、数据库、`pg_trgm`、应用和迁移账号、Traefik 网络及 GHCR 拉取权限。
2. 由运维维护该目录的 `.env.platform`。Compose 用 `--env-file .env.platform` 读取变量，只将各自的数据库连接传给两个容器。运行账号为 `skill_platform_app`（6432），迁移账号为 `skill_platform_migrator`（5432）。不要把数据库变量写入业务配置。
3. 参考 [业务配置模板](../deploy/.env.platform-app.example) 在服务器安全配置 `.env`，仅允许部署账号读取。沿用原生产值，特别是 `TOKEN_SECRET`、飞书回调、OSS 桶及访问凭据。使用 OSS 公网 Endpoint，确认新机出口可用。工作流不上传密钥或业务配置。不要将含密钥的配置输出至日志。
4. 与运维安排停写窗口，先备份旧库，停写后做最终一致性备份。请运维将原库的业务结构、数据、序列、索引及 `_prisma_migrations` 恢复到新库，保留平台管理的角色、扩展和授权。迁移角色应能维护恢复的表，应用角色应能读写业务数据。旧库保留，禁止两边同时接收写入。
5. 在两个库分别运行 [只读核对 SQL](../deploy/verify-platform.sql)，比较迁移记录、12 张表的行数和 OSS 引用摘要。差异未解释前暂停切换。摘要只检查数据库里的引用，仍需抽查历史文件下载。首次迁移是空基线，不能用它重建旧库。缺少迁移记录时先核实真实结构，禁止盲目标记已执行。

## 部署及验收

- 工作流 [Deploy skills-api to kocotree-01](../.github/workflows/deploy-platform.yml) 合入默认分支后，先按默认值运行测试和构建。确认上面的准备完成后，在 main 手动勾选 deploy。工作流使用仓库 SSH 变量、指纹和 KOCOTREE_SSH_PRIVATE_KEY，按镜像摘要部署。旧版发布标签不变。
- 部署检查恢复基线，运行独立的 Prisma 迁移，再检查运行账号和业务配置。容器健康后才将候选文件保存为 compose.yml。健康检查只验证进程，不能代替数据核验。
- 切换前在新机验证路由和证书。证书已签发时可用下列命令单独指定新机，保留原域名及 TLS 校验。

  ```sh
  curl --fail --resolve "skills-api.kktree.cn:443:${NEW_SERVER_IP}" https://skills-api.kktree.cn/health
  ```

- 在隔离测试客户端上将该域名仅解析至新机，确认飞书回调也抵达新机。抽查登录、目录、部门包、历史版本下载和安装。上传测试使用独立测试条目，避免覆盖共享 OSS 的已有对象。验收通过后再协调运维切换 DNS。旧端保持停写直至解析收敛。
- 切换后核对真实客户端请求和新机日志。下一次桌面发版前，先调整旧 release.yml 的后端部署目标，防止继续发布到旧机。

## 故障处理

首次部署失败时保留旧解析，核对候选容器状态和迁移结果，确保新机不再接收写入后才能恢复旧端。后续更新若健康检查失败，当前运行容器可能已被替换。先确认数据库与旧镜像兼容，再从服务器目录执行以下命令恢复最后成功的 compose.yml。

```sh
unset DATABASE_URL MIGRATION_DATABASE_URL
docker compose --env-file .env.platform -f compose.yml up -d --wait backend
```

成功更新时会将原文件留作 compose.previous.yml。镜像回退不会撤销 DDL。新库开始产生业务写入后，先停写并核对增量，再决定回退方案，禁止直接切回旧库。
