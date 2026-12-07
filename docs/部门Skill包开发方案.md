# 部门 Skill 包开发方案

- **状态**：已实现，待功能验收（按要求未运行测试）
- **适用项目**：`kocotree-skills-desktop`
- **交互原型参考**：[department-skill-packs.html](../artifacts/department-skill-packs/department-skill-packs.html)
- **更新时间**：2026-12-07

---

## 1. 背景与目标

当前员工在「Skill 浏览」广场中需要逐个搜索、查看并单独安装 Skill；新同事入职或跨岗位协作时，往往需要一次配齐多个常用 Skill，逐个安装成本高、易遗漏。

本期新增**「部门包」**能力，以交互原型 [department-skill-packs.html](../artifacts/department-skill-packs/department-skill-packs.html) 为准进行样式与交互开发，核心目标如下：

1. **按部门沉淀 Skill 集合**：支持查看各部门维护的 Skill 包（如「AI部 · 新人入门包」）。
2. **一键配齐与增量补齐**：自动对比本机已安装 Skill，支持「一键配齐全部」或「仅补充缺失项」。
3. **防误删安全卸载**：卸载部门包时自动识别“其他已安装部门包共用 / 手动单独安装”的 Skill，默认仅勾选当前包独占的 Skill，防止误删常用工具。
4. **自助建包与上传回填闭环**：支持同部门成员新建、编辑、删除本部门的部门包；若包内缺少某个 Skill，可直接跳转现有「上传 Skill」流程发布并自动回填到建包草稿中。

---

## 2. 核心概念与边界

| 概念 | 定义与约束 |
| --- | --- |
| 部门包（Department Pack） | 已发布广场 Skill 的**有序引用清单**，不单独打包或存储 Skill 压缩包。 |
| 所属部门 | 按创建人当前账号的组织部门（`User.departmentPath`）自动确定，只读不可手选。 |
| 包内 Skill 来源 | 可勾选任意已发布到广场的 Skill（不限发布部门），也可上传本机未发布 Skill 后加入。 |
| 管理权限 | 仅**所属部门与包一致的成员**（或 `ADMIN` 角色）可编辑、删除该部门包；全员均可浏览和一键安装任意部门包。 |
| 现有上传流程复用 | **不修改** [UploadPage.tsx](../src/components/UploadPage.tsx) 的解析、校验、AI 展示信息翻译与 AI 业务场景预选逻辑；仅通过外层草稿上下文与回调实现回填。 |

### 2.1 不在本期范围

- 不支持部门包嵌套部门包。
- 不支持部门包独立版本号管理（修改包清单后，已安装成员在卡片/详情页看到「补充缺失 N 个」即可按需增量补齐）。
- 删除部门包不会卸载员工本机已安装的 Skill 文件，也不会删除广场上的 Skill。

---

## 3. UI 样式与交互规范（对齐原型）

严格遵循 [department-skill-packs.html](../artifacts/department-skill-packs/department-skill-packs.html) 的设计系统与交互流程：

### 3.1 视觉 Token

- **主色**：`--green: #16883f`、`--green-hover: #117435`、`--green-dark: #125d2d`、`--mint: #edf7ef`、`--mint-border: #d0e7d6`
- **中性色**：`--ink: #1f2623`、`--ink-2: #4a544f`、`--muted: #7d8781`、`--line: #e6ebe6`、`--bg: #f8faf8`、`--sidebar: #f5f7f5`
- **状态色**：警告/部分安装 `--amber: #b86e18`（背景 `#fff6e8`），危险/删除 `--red: #be483c`（背景 `#fdf1ef`）
- **组件风格**：卡片白底 + `1px solid var(--line)`、圆角 `8px~12px`、紧凑 TipBar（可关闭）、Pill 标签（`green` / `amber` / `red` / `outline`）。

### 3.2 侧边栏与列表页

- **侧边栏入口**：在主导航增加「部门包」（`PageKey` 新增 `"packs"`），展示部门包总数 badge。
- **顶部操作区**：页面标题「部门包」+ 副标题 + 右侧主按钮「+ 新建部门包」。
- **可关闭 TipBar**：提示“一键配齐当前部门常用 Skill，支持增量补齐与安全卸载”。
- **筛选与搜索**：
  - 部门筛选 Chips：`全部`、`本部门`（高亮标记）及各已有部门。
  - 搜索框：支持按包名称、简介、包含 Skill 名称过滤。
- **部门包卡片（PackCard）状态**：
  - 展示：包名称、所属部门 Pill、包含 Skill 数量、本地已装进度（`已装 X/N`）、简介、最多展示部分 Skill 标签、最近更新信息。
  - 操作按钮根据本地安装状态自适应：
    - 全部未装：主按钮 `一键配齐 N 个`
    - 部分已装：主按钮 `补充缺失 N 个` + 次按钮 `卸载`
    - 全部已装：状态 Pill `已全部配齐` + 次按钮 `卸载`
  - 仅当前部门成员可见管理操作：`编辑` / `删除`（或点击卡片打开详情弹窗后操作）。

### 3.3 详情弹窗（查看与批量安装）

- 展示包名称、所属部门、简介、最后编辑人 & 更新时间、包内全部 Skill 清单。
- 每条 Skill 显示：名称、版本号、发布部门、当前本机状态（`未安装` / `已安装（来自其他包或单独安装）` / `存在本地同名冲突`）。
- **批量安装执行态**：
  - 点击「一键配齐 / 补充缺失」后，逐个调用本地安装器安装缺失 Skill，列表实时刷新每个 Skill 的安装进度（等待中 / 安装中 / 已完成 / 失败）。
  - 全部完成后刷新本地已安装列表，失败项支持单独重试或跳过。

### 3.4 安全卸载弹窗

- 列出包内当前本机已安装的 Skill。
- 智能区分两类状态并给出标签提示：
  - **可安全移除**（仅当前部门包包含，且非用户手动单独安装）：**默认勾选**。
  - **被其他已装部门包共用 / 单独安装过**：**默认不勾选**，并标注共用的包名，防止误删。
- 提供「恢复默认建议」快捷按钮及「确认卸载（N 个）」按钮。

### 3.5 创建 / 编辑部门包弹窗 + 上传新 Skill 回填闭环

- **表单字段**：
  - 包名称（必填，最多 32 字）
  - 所属部门（自动读取当前登录账号部门，只读禁用态）
  - 简介（选填）
- **双 Tab Skill 选择器**：
  - Tab 1：**广场已有 Skill**：支持关键词搜索、部门筛选、多选勾选；底部实时统计“已选 N 项”。
  - Tab 2：**本机未发布 Skill**：扫描本地存在但尚未发布到广场的 Skill，点击「去发布并加入」可带入包文件跳转到上传页。
- **「上传新 Skill」往返闭环**：
  1. 在建包/编辑弹窗点击「上传新 Skill」（或从「本机未发布 Skill」点击发布）：
     - 将当前弹窗草稿（`packId`、包名、简介、部门、已勾选 `selectedIds`）暂存到 `pendingPackReturn`。
     - 关闭建包弹窗，跳转到 `upload` 页。
  2. 在 `upload` 页：
     - **完全复用** [UploadPage.tsx](../src/components/UploadPage.tsx) 现有表单与 AI 辅助（ZIP/文件夹解析、AI 中文展示信息翻译、AI 业务场景预选、Tag 选择、发布校验）。
     - 在外层 [App.tsx](../src/App.tsx) 的 `.upload-page-host` 顶部渲染绿色提示条：「正在为「xxx」补充新 Skill，发布后自动加入当前包，原有草稿不会丢失」，并提供「取消并返回建包」按钮。
  3. 发布成功或取消：
     - **发布成功**：`onPublished(skill)` 收到新发布的 `SkillDetailDto` 后，将 `skill.id` 自动加入 `pendingPackReturn.selectedIds`，切回 `"packs"` 页面并自动重新打开建包/编辑弹窗恢复草稿。
     - **点击取消**：`onCancel()` 切回 `"packs"` 页面并恢复原草稿弹窗，已填内容与已选项完整保留。

---

## 4. 数据库设计（PostgreSQL + Prisma）

在 [schema.prisma](../backend/prisma/schema.prisma) 中新增两张表，不改动现有 `Skill`、`SkillVersion`、`User` 主流程字段：

```prisma
model DepartmentPack {
  id             String               @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  name           String
  departmentName String               @map("department_name")
  description    String               @default("")
  createdBy      String?              @map("created_by") @db.Uuid
  updatedBy      String?              @map("updated_by") @db.Uuid
  createdAt      DateTime             @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt      DateTime             @default(now()) @updatedAt @map("updated_at") @db.Timestamptz(6)

  creator User?                @relation("DepartmentPackCreatedBy", fields: [createdBy], references: [id], onDelete: SetNull)
  updater User?                @relation("DepartmentPackUpdatedBy", fields: [updatedBy], references: [id], onDelete: SetNull)
  items   DepartmentPackItem[]

  @@index([departmentName], map: "department_packs_department_name_idx")
  @@index([updatedAt(sort: Desc)], map: "department_packs_updated_at_idx")
  @@map("department_packs")
}

model DepartmentPackItem {
  id        String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  packId    String   @map("pack_id") @db.Uuid
  skillId   String   @map("skill_id") @db.Uuid
  sortOrder Int      @default(0) @map("sort_order")
  addedAt   DateTime @default(now()) @map("added_at") @db.Timestamptz(6)

  pack  DepartmentPack @relation(fields: [packId], references: [id], onDelete: Cascade)
  skill Skill          @relation(fields: [skillId], references: [id], onDelete: Cascade)

  @@unique([packId, skillId], map: "department_pack_items_pack_skill_key")
  @@index([skillId], map: "department_pack_items_skill_id_idx")
  @@map("department_pack_items")
}
```

### 部门口径说明

- 沿用现有 `User.departmentPath`（例如 `["KK树-运营中心 鳌虾-AI部"]`）提取最终展示部门名称（如 `AI部`），与广场「发布部门」筛选口径保持一致，避免前后端部门名称不匹配。
- 当某个 `Skill` 被归档或下架时，查询部门包详情时仅返回 `status = PUBLISHED` 的 Skill。

---

## 5. 后端 API 设计

在 `backend/src/routes/` 下新增 `department-pack.route.ts` 并注册到 `backend/src/app.ts`：

| 方法与路径 | 说明 | 权限 |
| --- | --- | --- |
| `GET /api/department-packs` | 获取部门包列表，支持 `?department=` 与 `?q=` 筛选；返回包基础信息、最后编辑人、`skills` 摘要（含 `id`、`slug`、`displayName`、`currentVersion`、`departmentName`） | 已登录用户 |
| `GET /api/department-packs/:packId` | 获取单个部门包详情 | 已登录用户 |
| `POST /api/department-packs` | 创建部门包；请求体 `{ name, description, skillIds }`，`departmentName` 由服务端从当前登录用户提取；校验 `skillIds` 均为已发布 Skill | 已登录用户（有所属部门） |
| `PATCH /api/department-packs/:packId` | 更新部门包名称、简介与 `skillIds` 清单（全量替换排序并更新 `updatedBy`） | 仅同部门成员或 `ADMIN` |
| `DELETE /api/department-packs/:packId` | 删除部门包（级联清理 `department_pack_items`，不动 Skill 本身） | 仅同部门成员或 `ADMIN` |

### 权限校验规则

- 非同部门且非 `ADMIN` 调用 `PATCH` / `DELETE` 时，统一返回 `403 FORBIDDEN`（提示“仅本部门成员可编辑或删除该部门包”）。
- 创建/编辑时若 `name` 为空或超过 32 字、或 `skillIds` 为空，返回 `400 INVALID_REQUEST`。

---

## 6. 前端架构与改造清单

### 6.1 API 与数据契约

- [src/api/contracts.ts](../src/api/contracts.ts)：新增 `DepartmentPackDto`、`DepartmentPackSkillItemDto`、`CreateDepartmentPackInput`、`UpdateDepartmentPackInput`、`PendingPackDraft`。
- 新增 `src/api/httpDepartmentPacksApi.ts`：封装部门包 CRUD 请求，并在 [src/api/index.ts](../src/api/index.ts) 导出。
- [src/api/mockSkillApi.ts](../src/api/mockSkillApi.ts) / [src/api/mockData.ts](../src/api/mockData.ts)：补充部门包 Mock 数据与增删改查实现，支持离线演示与单测。

### 6.2 新增组件（`src/components/`）

| 文件 | 职责 |
| --- | --- |
| `DepartmentPacksPage.tsx` | 部门包主列表页（PageHead、TipBar、部门筛选 Chips、搜索框、PackCard 栅格与空态） |
| `DepartmentPackDetailModal.tsx` | 部门包详情弹窗、单个 Skill 状态展示、一键配齐/补齐进度反馈与冲突提示 |
| `DepartmentPackFormModal.tsx` | 新建/编辑部门包弹窗、双 Tab 选择器（广场已有 / 本机未发布）、触发「上传新 Skill」 |
| `DepartmentPackUninstallModal.tsx` | 安全卸载弹窗：区分独占 Skill 与其他包共用/手动安装 Skill，支持「恢复默认建议」 |
| `DepartmentPackDeleteModal.tsx` | 删除确认弹窗（明确说明不会卸载本机文件与广场 Skill） |

### 6.3 `App.tsx` 集成与上传回流（零侵入 `UploadPage.tsx`）

在 [src/App.tsx](../src/App.tsx) 中完成状态串联：

1. `PageKey` 增加 `"packs"`，侧边栏增加「部门包」菜单项。
2. 新增状态 `pendingPackReturn: PendingPackDraft | null` 与 `packModalState`（控制建包弹窗打开与草稿恢复）。
3. 提供 `startUploadFromPack(draft, prefillLocalSkill?)`：
   - 保存 `pendingPackReturn = draft`
   - 若来自“本机未发布 Skill”，复用现有 `localSkillService.packageSkill` 生成 `uploadInitialPackage`
   - 设置 `uploadReturnPage = "packs"`，切换 `activePage = "upload"`。
4. 在 `.upload-page-host` 顶部（[App.tsx#L1911](../src/App.tsx#L1911)）：
   - 当 `pendingPackReturn !== null` 时，在 `<UploadPage />` 上方渲染绿色回流横幅（提示目标包名称与「取消并返回建包」按钮）。
   - **[UploadPage.tsx](../src/components/UploadPage.tsx) 保持零改动**，原有解析、AI 翻译、AI 业务场景预选、Tag 选择、发布校验全部原样运行。
5. 回调闭环：
   - `handlePublished(skill)`：若存在 `pendingPackReturn`，把 `skill.id` 追加进 `pendingPackReturn.selectedSkillIds`，切回 `"packs"` 并自动打开 `DepartmentPackFormModal` 恢复草稿，同时清空 `pendingPackReturn`。
   - `onCancel()`：若存在 `pendingPackReturn`，切回 `"packs"` 并恢复 `DepartmentPackFormModal` 原草稿。

### 6.4 本地批量安装与卸载复用

- **批量安装**：复用现有 `handleInstallVersion` / `tauriInstaller` 安装逻辑，按顺序安装缺失的 Skill，每完成一个更新本地 `installedSkillIds` 与弹窗内单条状态；遇同名冲突或网络错误时标记该项状态而不中断其余项。
- **批量卸载**：复用现有 `tauriInstaller` 卸载能力，仅对用户在 `DepartmentPackUninstallModal` 中最终勾选的 Skill 执行卸载，并同步刷新本地 Skill 列表。

---

## 7. 实施步骤与验收标准

### 7.1 开发排期

1. **阶段一：数据与后端接口**
   - 更新 `schema.prisma` 并生成迁移脚本。
   - 实现 `department-pack` repository、service、route 及权限校验单元测试。
   - 更新 `docs/openapi.yaml` 并重新生成前端类型 `src/api/schema.d.ts`。
2. **阶段二：前端部门包页面与弹窗**
   - 新增 API 封装与 Mock 数据。
   - 按 [department-skill-packs.html](../artifacts/department-skill-packs/department-skill-packs.html) 样式实现列表页与 4 个弹窗组件。
3. **阶段三：上传回流与端到端联调**
   - 在 `App.tsx` 接入 `"packs"` 路由、草稿暂存与上传回填闭环。
   - 联调 Tauri 本地批量安装/卸载与权限边界。

### 7.2 验收标准

- [ ] 部门包列表、部门筛选、搜索、卡片三种安装状态（未装 / 部分装 / 已配齐）与原型样式一致。
- [ ] 一键配齐 / 补充缺失可正确批量安装缺失项，并实时展示进度与结果。
- [ ] 卸载弹窗能正确识别“其他已装部门包共用”与“手动单独安装”的 Skill，默认不勾选共用项。
- [ ] 非本部门成员无法编辑或删除其他部门的部门包（前端隐藏/禁用入口 + 后端 `403` 拦截）。
- [ ] 建包/编辑时点击「上传新 Skill」，可完整复用现有上传页（含 AI 翻译与 AI 场景预选），发布后自动回到建包弹窗并勾选新 Skill，取消后原有草稿不丢失。


## 8. 本次实现记录（2026-12-03）

- 已实现部门包 API、同部门/管理员权限、已发布 Skill 校验与有序清单替换。
- 已接入部门包页面、四个弹窗、搜索筛选、批量安装及安全卸载。
- 上传回流由 App 管理草稿和回调；UploadPage.tsx 未修改。
- 本机来源记录保存在 `localStorage` 的 `kocotree.department-pack-ownership.v1` 中，包含手动安装标记、包引用、安装时间和内容哈希。来源丢失、记录损坏、安装指纹变化或本地修改时，默认按需保留，不能判定为本包独占。
- 通过部门包补齐时，同时记录包对已有 Skill 的引用。仅浏览包或因重叠而显示“已配齐”，不自动取得安装归属。卸载未勾选的剩余独占项转为手动保留；删除包只解除包引用。
- 批量安装顺序执行，禁止自动覆盖同名冲突；单项失败继续，支持重试和跳过。统计上报失败不把已成功写入的安装标成失败。
- Mock 部门包数据与 CRUD 已补充，正式运行继续使用真实 HTTP，不自动回退 Mock。
- OpenAPI 与生成类型已更新，Prisma Client 已生成。
- 数据库 `pg.kktree.cn:5432/skill_platform` 已成功执行 `20261203000000_add_department_packs` 迁移。
- 前后端 TypeScript 编译检查通过。未运行自动化测试或交互测试，以上验收清单保留待验收状态。
- 未提交、未推送代码。


## 9. 评审修复记录（2026-12-07）

本节覆盖前文涉及权限、并发、卸载和上传回填的旧实现说明。

- 权限改为比较包创建时保存的完整 `departmentPath`，简称仅用于展示。现有用户模型没有稳定部门 ID，因此暂用完整路径；组织改名或调整层级后需明确迁移包的归属。
- 新增迁移 `20261207000000_department_pack_safety`，增加 `department_path` 和 `revision`。经用户授权，该迁移已在 `pg.kktree.cn/skill_platform` 执行，字段已确认存在，待补归属的历史包数量为 0。其他环境部署后端前仍需执行该迁移。
- 历史包缺少可信的完整组织路径，迁移保留空路径，不按简称或创建人的当前部门猜测归属。空路径包仍可浏览、安装，由管理员维护。恢复部门成员管理权限前，需确认每个包的真实完整路径，再更新 `department_path` 并递增 `revision`。
- 更新接口要求 `expectedRevision`。数据库事务内使用条件更新原子比较并递增版本，再更新有序成员；冲突返回 `409 PACK_CONFLICT`，不覆盖他人修改。前端保留当前草稿，用户可复制内容后重新打开编辑窗口合并。
- 单包读取、保存结果不再调用全量列表。包内 Skill 使用批量摘要查询，避免逐条查询，也不再携带详情专用字段。
- UUID 使用完整格式校验；简介最多 500 字，前端和 OpenAPI 同步约束。
- 切换到部门包、窗口重新获得焦点、打开详情或编辑时刷新数据。安装拿到的最新包同时更新卡片。单项重试合并进度，保留其他项结果。
- 卸载弹窗打开前和执行前核对实际文件内容。原生扫描只返回安装元数据哈希，因此复用本地打包产生的内容哈希核对实际文件，无法读取或校验时不执行删除。
- 卸载确认绑定所有本地副本的状态、路径、内容哈希、安装时间和归属快照。执行前出现变化时刷新列表并要求重新选择；用户看到风险后仍可主动勾选修改过或共用的 Skill。部分失败后计数只包含仍存在且快照未变的选择。
- 远端已删除包的引用在取得完整列表后清理，相关 Skill 转为手动保留，避免清理引用后突然成为默认可删除项。普通卸载成功且已无同 ID 副本时清理台账。
- 上传回填绑定上传会话；本地管理开启其他上传时将原建包草稿保留，解除回填关系。取消、退出登录或更换会话后，旧发布回调不能改写当前草稿。
- Mock 同步完整路径权限、版本冲突、简介上限和更新时间倒序；新增组件和服务已展开格式。
- 按本轮要求，未新增或运行测试，未运行编译检查。仅生成 OpenAPI 类型、Prisma 客户端并格式化相关文件。未提交、未推送；原有登录改动和 artifacts 原样保留。


## 10. 最终界面与交付记录

- 部门包入口位于“我发布的 Skill”下面。
- 创建/编辑弹窗按原型恢复为 860px 双栏，左侧基本信息、右侧 Skill 选择；恢复作者、部门、分类数量、上传回填高亮与固定底部操作区，移除额外的排序列表。成员顺序仍按选入顺序保存。
- 卸载弹窗使用独立的已验证记录，不让原始扫描覆盖修改标记；循环内只重新校验当前项，失败后统一重扫整个包。无法确认时禁用卸载并要求重新打开弹窗。
- 建包草稿恢复时剔除上传会话字段。
- 已成功构建 Apple Silicon DMG（0.2.8），包含 TypeScript、Vite 和 Rust release 构建。未运行自动化测试。
- DMG 连接 `https://skills-api.kktree.cn`。此次仅提交分支代码，不创建发布标签或部署线上后端；线上后端未更新时部门包 API 仍返回 404。
- 登录链接修复独立提交；部门包原型随功能入库。员工使用统计产物与 DMG 不纳入本次提交。
