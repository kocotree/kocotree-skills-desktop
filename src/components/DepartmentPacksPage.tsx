import { scanPackSkillsForRemoval } from "../api/departmentPackLocal";
import { useEffect, useRef, useState } from "react";
import {
  departmentPacksApi,
  installer,
  localSkillService,
  skillApi,
  usesRealInstaller,
  getUninstallableSkillRecords,
  type DepartmentPackDto,
  type LocalSkillRecord,
  type PendingPackDraft,
  type UserDto,
} from "../api";
import {
  claimPack,
  departmentName,
  forgetPack,
  forgetSkill,
  reconcilePackOwnership,
  sameDepartment,
  uninstallSnapshot,
  type PackUninstallSelection,
} from "../api/departmentPackOwnership";
import { Toast } from "./ui";
import { DepartmentPackFormModal } from "./DepartmentPackFormModal";
import {
  DepartmentPackDetailModal,
  type PackProgress,
} from "./DepartmentPackDetailModal";
import { DepartmentPackDeleteModal } from "./DepartmentPackDeleteModal";
import { DepartmentPackUninstallModal } from "./DepartmentPackUninstallModal";
import "./DepartmentPacksPage.css";
export function DepartmentPacksPage({
  active,
  user,
  records,
  draft,
  onDraft,
  onUpload,
  onRecords,
  onCount,
  onLogin,
  onBusy,
}: {
  active: boolean;
  user: UserDto | null;
  records: LocalSkillRecord[];
  draft: PendingPackDraft | null;
  onDraft: (value: PendingPackDraft | null) => void;
  onUpload: (
    draft: PendingPackDraft,
    record?: LocalSkillRecord,
  ) => Promise<void>;
  onRecords: (records: LocalSkillRecord[]) => void;
  onCount: (count: number) => void;
  onLogin: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const [packs, setPacks] = useState<DepartmentPackDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("全部");
  const [tip, setTip] = useState(true);
  const [detail, setDetail] = useState<DepartmentPackDto | null>(null);
  const [deleting, setDeleting] = useState<DepartmentPackDto | null>(null);
  const [uninstall, setUninstall] = useState<DepartmentPackDto | null>(null);
  const [uninstallRecords, setUninstallRecords] = useState<LocalSkillRecord[]>(
    [],
  );
  const [uninstallVerificationError, setUninstallVerificationError] =
    useState("");
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [progress, setProgress] = useState<PackProgress>({});
  const mine = departmentName(user?.departmentPath);
  const installed = new Set(
    records.filter((r) => r.skillId).map((r) => r.skillId),
  );
  const canManage = (pack: DepartmentPackDto) =>
    !!user &&
    (user.role === "ADMIN" ||
      sameDepartment(user.departmentPath, pack.departmentPath));
  const reloadSequence = useRef(0);
  async function reload() {
    const sequence = ++reloadSequence.current;
    setLoading(true);
    try {
      const values = await departmentPacksApi.list();
      if (sequence !== reloadSequence.current) return;
      reconcilePackOwnership(values.map((pack) => pack.id));
      setPacks(values);
      onCount(values.length);
      setError("");
    } catch (e) {
      if (sequence === reloadSequence.current)
        setError(e instanceof Error ? e.message : "加载失败");
    } finally {
      if (sequence === reloadSequence.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (user) void reload();
    else {
      setPacks([]);
      onCount(0);
      setLoading(false);
    }
    const refresh = () => {
      if (user && active && !locked.current) void reload();
    };
    window.addEventListener("focus", refresh);
    return () => {
      reloadSequence.current++;
      window.removeEventListener("focus", refresh);
    };
  }, [user?.id, active]);
  function updatePack(pack: DepartmentPackDto) {
    // Prevent an older in-flight list response from replacing this fresh detail.
    reloadSequence.current++;
    setLoading(false);
    setPacks((values) =>
      [...values.filter((value) => value.id !== pack.id), pack].sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      ),
    );
  }
  async function openDetail(pack: DepartmentPackDto) {
    await action(async () => {
      const current = await departmentPacksApi.get(pack.id);
      updatePack(current);
      setProgress({});
      setDetail(current);
    });
  }
  async function openUninstall(pack: DepartmentPackDto) {
    await action(async () => {
      if (!usesRealInstaller) throw new Error("本地卸载仅支持桌面客户端");
      const values = await departmentPacksApi.list();
      reconcilePackOwnership(values.map((value) => value.id));
      reloadSequence.current++;
      setLoading(false);
      setPacks(values);
      onCount(values.length);
      const current = values.find((value) => value.id === pack.id);
      if (!current) throw new Error("部门包已被删除，请刷新列表");
      const verified = await scanPackSkillsForRemoval(
        current.skills.map((skill) => skill.id),
      );
      onRecords(verified);
      setUninstallRecords(verified);
      setUninstallVerificationError("");
      setUninstall(current);
      setDetail(null);
    });
  }
  async function uninstallSelected(selection: PackUninstallSelection[]) {
    if (!uninstall) return;
    await action(async () => {
      if (!usesRealInstaller) throw new Error("本地卸载仅支持桌面客户端");
      if (uninstallVerificationError) return;
      const failures: string[] = [];
      try {
        let local = await scanPackSkillsForRemoval(
          selection.map((item) => item.skillId),
        );
        for (const item of selection) {
          if (
            local.some((record) => record.skillId === item.skillId) &&
            uninstallSnapshot(local, item.skillId) !== item.snapshot
          ) {
            throw new Error(
              "本地 Skill 或安装归属已变化，请重新选择并确认卸载",
            );
          }
        }
        for (const item of selection) {
          try {
            // Verify only the item about to be removed; keep the modal's verified snapshot.
            local = await scanPackSkillsForRemoval([item.skillId]);
            if (!local.some((record) => record.skillId === item.skillId)) {
              forgetSkill(item.skillId);
              continue;
            }
            if (uninstallSnapshot(local, item.skillId) !== item.snapshot) {
              throw new Error(
                "本地 Skill 或安装归属已变化，请重新选择并确认卸载",
              );
            }
            const record = getUninstallableSkillRecords(local).get(
              item.skillId,
            );
            if (!record)
              throw new Error(
                "无法确认本地安装归属，请在本地 Skill 管理中检查",
              );
            local = await localSkillService.remove({
              skillId: item.skillId,
              skillName: record.skillName,
            });
            forgetSkill(item.skillId);
            // Native removal returns metadata-only scans. Never replace the modal's
            // verified modification flags with these raw records.
            onRecords(local);
          } catch (error) {
            failures.push(error instanceof Error ? error.message : "卸载失败");
          }
        }
      } catch (error) {
        failures.push(
          error instanceof Error ? error.message : "无法校验本地 Skill",
        );
      }
      if (failures.length) {
        // Refresh the whole pack once, including unselected modified installations.
        try {
          const verified = await scanPackSkillsForRemoval(
            uninstall.skills.map((skill) => skill.id),
          );
          setUninstallRecords(verified);
          setUninstallVerificationError("");
          onRecords(verified);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "读取本地内容失败";
          setUninstallVerificationError(
            `无法确认当前本地状态：${message}。请关闭弹窗，处理读取问题后重新打开。`,
          );
        }
        throw new Error(failures.join("；"));
      }
      forgetPack(uninstall.id);
      setUninstall(null);
      Toast.success("部门包卸载完成，未勾选的 Skill 已保留");
    });
  }
  function lock(value: boolean) {
    locked.current = value;
    setBusy(value);
    onBusy(value);
  }
  async function action(fn: () => Promise<void>) {
    if (locked.current) return;
    lock(true);
    try {
      await fn();
    } catch (e) {
      Toast.error(e instanceof Error ? e.message : "操作失败");
    } finally {
      lock(false);
    }
  }
  async function edit(pack?: DepartmentPackDto) {
    await action(async () => {
      const current = pack ? await departmentPacksApi.get(pack.id) : undefined;
      if (current) updatePack(current);
      setDetail(null);
      onDraft({
        packId: current?.id ?? null,
        expectedRevision: current?.revision,
        name: current?.name ?? "",
        description: current?.description ?? "",
        departmentName: current?.departmentName ?? mine,
        selectedSkillIds: current?.skills.map((skill) => skill.id) ?? [],
      });
    });
  }
  async function installPack(pack: DepartmentPackDto, retryIds?: string[]) {
    await action(async () => {
      if (!usesRealInstaller) throw new Error("本地安装仅支持桌面客户端");
      const current = await departmentPacksApi.get(pack.id);
      updatePack(current);
      setDetail(current);
      let local = await localSkillService.scanSkills();
      onRecords(local);
      const present = new Set(local.map((r) => r.skillId));
      const targets = current.skills.filter(
        (s) => !present.has(s.id) && (!retryIds || retryIds.includes(s.id)),
      );
      for (const s of current.skills) {
        const record = local.find((r) => r.skillId === s.id);
        if (record) claimPack(pack.id, record);
      }
      const queued = Object.fromEntries(
        targets.map((s) => [s.id, { state: "等待中" as const }]),
      );
      setProgress((previous) =>
        retryIds ? { ...previous, ...queued } : queued,
      );
      for (const s of targets) {
        setProgress((p) => ({ ...p, [s.id]: { state: "安装中" } }));
        try {
          if (
            local.some((r) => r.skillName === s.skillName && r.skillId !== s.id)
          )
            throw new Error("存在本地同名冲突，请先在本地 Skill 管理中处理");
          const skill = await skillApi.getSkill(s.id);
          const ticket = await skillApi.getDownloadTicket(
            s.id,
            skill.currentVersion.id,
          );
          const result = await installer.install({
            skill,
            version: skill.currentVersion,
            ticket,
            force: false,
          });
          claimPack(pack.id, result.record, true);
          local = [...local.filter((r) => r.skillId !== s.id), result.record];
          onRecords(local);
          let message = result.notices.join("；");
          try {
            await skillApi.recordInstallation({
              eventId: crypto.randomUUID(),
              skillId: s.id,
              versionId: skill.currentVersion.id,
              installedAt:
                result.record.installedAt || new Date().toISOString(),
            });
          } catch {
            message = `${message} 安装成功，安装统计上报失败`.trim();
          }
          setProgress((p) => ({ ...p, [s.id]: { state: "已完成", message } }));
        } catch (e) {
          setProgress((p) => ({
            ...p,
            [s.id]: {
              state: "失败",
              message: e instanceof Error ? e.message : "安装失败",
            },
          }));
        }
      }
      try {
        onRecords(await localSkillService.scanSkills());
      } catch {
        Toast.error("安装结束，本机列表刷新失败，请重新扫描");
      }
    });
  }
  if (!user)
    return (
      <section className="dp-page">
        <h1>部门包</h1>
        <p>登录后浏览和安装部门包。</p>
        <button onClick={onLogin}>登录</button>
      </section>
    );
  const visible = packs.filter(
    (p) =>
      (filter === "全部" ||
        (filter === "本部门"
          ? sameDepartment(user.departmentPath, p.departmentPath)
          : p.departmentName === filter)) &&
      `${p.name} ${p.description} ${p.skills.map((s) => s.displayName).join(" ")}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <section className="dp-page">
      <header className="dp-head">
        <div>
          <h1>部门包</h1>
          <p>按部门整理常用 Skill，一次配齐工作所需</p>
        </div>
        <button
          className="primary"
          disabled={!mine || busy}
          title={!mine ? "请先完善账号所属部门" : undefined}
          onClick={() => edit()}
        >
          ＋ 新建部门包
        </button>
      </header>
      {tip && (
        <aside className="dp-tip">
          一键配齐当前部门常用 Skill，支持增量补齐与安全卸载
          <button aria-label="关闭提示" onClick={() => setTip(false)}>
            ×
          </button>
        </aside>
      )}
      <div className="dp-filters">
        <div className="dp-actions">
          {[
            "全部",
            "本部门",
            ...new Set(packs.map((p) => p.departmentName)),
          ].map((d) => (
            <button
              key={d}
              className={filter === d ? "selected" : ""}
              onClick={() => setFilter(d)}
            >
              {d}
            </button>
          ))}
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索包名称、简介或 Skill"
          aria-label="搜索部门包"
        />
      </div>
      {error && (
        <p role="alert">
          {error} <button onClick={() => void reload()}>重新加载</button>
        </p>
      )}
      {loading ? (
        <p>正在加载部门包…</p>
      ) : (
        <div className="dp-grid">
          {visible.map((pack) => {
            const count = pack.skills.filter((s) => installed.has(s.id)).length;
            const missing = pack.skills.length - count;
            return (
              <article className="dp-card" key={pack.id}>
                <div className="dp-actions">
                  <span className="dp-pill">{pack.departmentName}</span>
                  <span
                    className={`dp-pill ${missing && count ? "amber" : ""}`}
                  >
                    已装 {count}/{pack.skills.length}
                  </span>
                </div>
                <button
                  className="dp-title"
                  disabled={busy}
                  onClick={() => void openDetail(pack)}
                >
                  {pack.name}
                </button>
                <p>{pack.description || "暂无简介"}</p>
                <div className="dp-tags">
                  {pack.skills.slice(0, 4).map((s) => (
                    <span key={s.id}>{s.displayName}</span>
                  ))}
                  {pack.skills.length > 4 && (
                    <span>＋{pack.skills.length - 4}</span>
                  )}
                </div>
                <small>
                  {pack.skills.length} 个 Skill ·{" "}
                  {new Date(pack.updatedAt).toLocaleDateString()} 更新
                </small>
                <div className="dp-actions dp-card-actions">
                  {missing > 0 ? (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => void installPack(pack)}
                    >
                      {count ? "补充缺失" : "一键配齐"} {missing} 个
                    </button>
                  ) : (
                    <span className="dp-pill">
                      {pack.skills.length ? "已全部配齐" : "暂无可安装 Skill"}
                    </span>
                  )}
                  {count > 0 && (
                    <button
                      disabled={busy}
                      onClick={() => void openUninstall(pack)}
                    >
                      卸载
                    </button>
                  )}
                  {canManage(pack) && (
                    <>
                      <button disabled={busy} onClick={() => edit(pack)}>
                        编辑
                      </button>
                      <button
                        className="danger"
                        disabled={busy}
                        onClick={() => setDeleting(pack)}
                      >
                        删除
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {!loading && !error && !visible.length && (
        <div className="dp-empty">没有符合条件的部门包</div>
      )}
      {draft && (
        <DepartmentPackFormModal
          draft={draft}
          localSkills={records}
          onChange={onDraft}
          busy={busy}
          onClose={() => {
            if (!busy) onDraft(null);
          }}
          onSave={() =>
            void action(async () => {
              await departmentPacksApi.save(draft.packId, {
                name: draft.name,
                description: draft.description,
                skillIds: draft.selectedSkillIds,
                expectedRevision: draft.expectedRevision,
              });
              onDraft(null);
              await reload();
              Toast.success("部门包已保存");
            })
          }
          onUpload={(record) => void action(() => onUpload(draft, record))}
          onDelete={
            draft.packId
              ? () => {
                  const pack = packs.find((value) => value.id === draft.packId);
                  if (pack) {
                    onDraft(null);
                    setDeleting(pack);
                  }
                }
              : undefined
          }
        />
      )}
      {detail && (
        <DepartmentPackDetailModal
          pack={detail}
          records={records}
          progress={progress}
          busy={busy}
          canManage={canManage(detail)}
          onClose={() => {
            if (!busy) setDetail(null);
          }}
          onInstall={(ids) => void installPack(detail, ids)}
          onSkip={(id) =>
            setProgress((p) => ({ ...p, [id]: { state: "已跳过" } }))
          }
          onEdit={() => edit(detail)}
          onDelete={() => {
            setDeleting(detail);
            setDetail(null);
          }}
          onUninstall={() => void openUninstall(detail)}
        />
      )}
      {deleting && (
        <DepartmentPackDeleteModal
          pack={deleting}
          busy={busy}
          onClose={() => {
            if (!busy) setDeleting(null);
          }}
          onConfirm={() =>
            void action(async () => {
              await departmentPacksApi.delete(deleting.id);
              setDeleting(null);
              await reload();
            })
          }
        />
      )}
      {uninstall && (
        <DepartmentPackUninstallModal
          key={uninstall.id}
          pack={uninstall}
          packs={packs}
          records={uninstallRecords}
          verificationError={uninstallVerificationError}
          busy={busy}
          onClose={() => {
            if (!busy) setUninstall(null);
          }}
          onConfirm={(selection) => void uninstallSelected(selection)}
        />
      )}
    </section>
  );
}
