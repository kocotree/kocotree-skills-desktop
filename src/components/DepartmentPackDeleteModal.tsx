import type { DepartmentPackDto } from "../api";
import { Modal } from "./ui";
export function DepartmentPackDeleteModal({
  pack,
  busy,
  onClose,
  onConfirm,
}: {
  pack: DepartmentPackDto;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      title={`删除 ${pack.name}？`}
      visible
      width={520}
      onCancel={onClose}
      maskClosable={!busy}
      closeOnEsc={!busy}
      footer={null}
    >
      <div className="dp-form">
        <p>仅删除部门包清单，不会卸载本机 Skill 文件，也不会删除广场 Skill。</p>
        <div className="dp-actions dp-footer">
          <button disabled={busy} onClick={onClose}>
            取消
          </button>
          <button className="danger" disabled={busy} onClick={onConfirm}>
            {busy ? "删除中…" : "删除部门包"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
