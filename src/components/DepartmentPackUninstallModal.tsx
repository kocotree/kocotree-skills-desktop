import { useState } from "react";
import type { DepartmentPackDto, LocalSkillRecord } from "../api";
import {
  ownershipOf,
  uninstallSnapshot,
  type PackUninstallSelection,
} from "../api/departmentPackOwnership";
import { Modal } from "./ui";

export function DepartmentPackUninstallModal({
  pack,
  packs,
  records,
  verificationError,
  busy,
  onClose,
  onConfirm,
}: {
  pack: DepartmentPackDto;
  packs: DepartmentPackDto[];
  records: LocalSkillRecord[];
  verificationError: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (selection: PackUninstallSelection[]) => void;
}) {
  const rows = pack.skills.flatMap((skill) => {
    const copies = records.filter((record) => record.skillId === skill.id);
    if (!copies.length) return [];
    const owners = copies.map(ownershipOf);
    const shared = [
      ...new Set(
        owners.flatMap((owner) => owner.packs.filter((id) => id !== pack.id)),
      ),
    ];
    const manual = owners.some((owner) => owner.manual);
    const modified = copies.some(
      (record) => record.status === "PLATFORM_MODIFIED",
    );
    return [
      {
        skill,
        shared,
        manual,
        modified,
        safe:
          !manual &&
          !shared.length &&
          owners.every((owner) => owner.packs.includes(pack.id)),
        snapshot: uninstallSnapshot(records, skill.id),
      },
    ];
  });
  const defaults = (): PackUninstallSelection[] =>
    rows
      .filter((row) => row.safe)
      .map((row) => ({ skillId: row.skill.id, snapshot: row.snapshot }));
  const [selected, setSelected] = useState(defaults);
  // A vanished or changed installation no longer carries the previous approval.
  const currentSelection = (verificationError ? [] : selected).filter((item) =>
    rows.some(
      (row) => row.skill.id === item.skillId && row.snapshot === item.snapshot,
    ),
  );
  return (
    <Modal
      title={`卸载 ${pack.name}`}
      visible
      width={740}
      onCancel={onClose}
      maskClosable={!busy}
      closeOnEsc={!busy}
      footer={null}
    >
      <div className="dp-form">
        <p>
          默认只移除本包独占的
          Skill。勾选共用项会影响其他部门包；勾选修改过的项会将本地修改一并移到回收站。
        </p>
        {verificationError && <p role="alert">{verificationError}</p>}
        <div className="dp-picker">
          {rows.map((row) => (
            <label className="dp-row" key={row.skill.id}>
              <input
                type="checkbox"
                disabled={busy || !!verificationError}
                checked={currentSelection.some(
                  (item) => item.skillId === row.skill.id,
                )}
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? [
                          ...currentSelection,
                          { skillId: row.skill.id, snapshot: row.snapshot },
                        ]
                      : currentSelection.filter(
                          (item) => item.skillId !== row.skill.id,
                        ),
                  )
                }
              />
              <span>
                <strong>{row.skill.displayName}</strong>
                <small>
                  {verificationError
                    ? "无法确认本地状态，暂不可卸载"
                    : row.safe
                      ? "可安全移除"
                      : [
                          row.modified
                            ? "本地内容已修改，建议保留"
                            : row.manual
                              ? "单独安装过、原包已删除或来源不明，建议保留"
                              : "",
                          ...row.shared.map(
                            (id) =>
                              `共用：${packs.find((p) => p.id === id)?.name || "其他已安装部门包"}`,
                          ),
                        ]
                          .filter(Boolean)
                          .join("；")}
                </small>
              </span>
            </label>
          ))}
        </div>
        <div className="dp-actions dp-footer">
          <button
            disabled={busy || !!verificationError}
            onClick={() => setSelected(defaults())}
          >
            恢复默认建议
          </button>
          <button disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            className="danger"
            disabled={busy || !!verificationError}
            onClick={() => onConfirm(currentSelection)}
          >
            {busy ? "正在卸载…" : `确认卸载（${currentSelection.length} 个）`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
