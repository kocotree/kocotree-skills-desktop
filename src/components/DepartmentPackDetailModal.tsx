import type { DepartmentPackDto, LocalSkillRecord } from "../api";
import { Modal } from "./ui";
export type PackProgress = Record<
  string,
  {
    state: "等待中" | "安装中" | "已完成" | "失败" | "已跳过";
    message?: string;
  }
>;
export function DepartmentPackDetailModal({
  pack,
  records,
  progress,
  busy,
  onClose,
  onInstall,
  onSkip,
  onUninstall,
  onEdit,
  onDelete,
  canManage,
}: {
  pack: DepartmentPackDto;
  records: LocalSkillRecord[];
  progress: PackProgress;
  busy: boolean;
  onClose: () => void;
  onInstall: (ids?: string[]) => void;
  onSkip: (id: string) => void;
  onUninstall: () => void;
  onEdit: () => void;
  onDelete: () => void;
  canManage: boolean;
}) {
  const installed = new Set(records.map((r) => r.skillId));
  const missing = pack.skills.filter((s) => !installed.has(s.id));
  return (
    <Modal
      title={pack.name}
      visible
      width={780}
      onCancel={onClose}
      maskClosable={!busy}
      closeOnEsc={!busy}
      footer={null}
    >
      <div className="dp-form">
        <span className="dp-pill">{pack.departmentName}</span>
        <p>{pack.description}</p>
        <small>
          最后编辑：{pack.updatedBy?.name || "未知"} ·{" "}
          {new Date(pack.updatedAt).toLocaleString()}
        </small>
        <div className="dp-picker">
          {pack.skills.map((s) => {
            const job = progress[s.id];
            const conflict = records.some(
              (r) => r.skillName === s.skillName && r.skillId !== s.id,
            );
            return (
              <div className="dp-row" key={s.id}>
                <span>
                  <strong>{s.displayName}</strong>
                  <small>
                    v{s.currentVersion.version} · {s.departmentName}
                  </small>
                  <small>{job?.message}</small>
                </span>
                <span
                  className={`dp-pill ${job?.state === "失败" || conflict ? "amber" : ""}`}
                >
                  {job?.state ||
                    (installed.has(s.id)
                      ? "已安装（来自本包、其他包或单独安装）"
                      : conflict
                        ? "存在本地同名冲突"
                        : "未安装")}
                </span>
                {job?.state === "失败" && (
                  <>
                    <button disabled={busy} onClick={() => onInstall([s.id])}>
                      重试
                    </button>
                    <button disabled={busy} onClick={() => onSkip(s.id)}>
                      跳过
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <div className="dp-actions dp-footer">
          {canManage && (
            <>
              <button disabled={busy} onClick={onEdit}>
                编辑
              </button>
              <button disabled={busy} className="danger" onClick={onDelete}>
                删除
              </button>
            </>
          )}
          <button
            disabled={busy || !pack.skills.some((s) => installed.has(s.id))}
            onClick={onUninstall}
          >
            卸载
          </button>
          <button
            className="primary"
            disabled={busy || !missing.length}
            onClick={() => onInstall()}
          >
            {busy
              ? "正在安装…"
              : missing.length
                ? `补充缺失 ${missing.length} 个`
                : "已全部配齐"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
