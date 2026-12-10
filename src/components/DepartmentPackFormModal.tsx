import { useEffect, useId, useState } from "react";
import {
  skillApi,
  type PendingPackDraft,
  type LocalSkillRecord,
  type SkillSummaryDto,
} from "../api";
import { departmentName } from "../api/departmentPackOwnership";
import { Modal } from "./ui";
import { AppIcon } from "./AppIcon";
export function DepartmentPackFormModal({
  draft,
  localSkills,
  onChange,
  onClose,
  onSave,
  onUpload,
  onDelete,
  busy,
}: {
  draft: PendingPackDraft;
  localSkills: LocalSkillRecord[];
  onChange: (draft: PendingPackDraft) => void;
  onClose: () => void;
  onSave: () => void;
  onUpload: (record?: LocalSkillRecord) => void;
  onDelete?: () => void;
  busy: boolean;
}) {
  const [skills, setSkills] = useState<SkillSummaryDto[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("catalog");
  const [query, setQuery] = useState("");
  const pickerId = useId();
  const isEdit = draft.packId !== null;
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const all: SkillSummaryDto[] = [];
        let page = 1;
        while (true) {
          const result = await skillApi.listSkills({ page, pageSize: 100 });
          all.push(...result.items);
          if (all.length >= result.total || !result.items.length) break;
          page++;
        }
        if (alive) setSkills(all);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "加载失败");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  const selected = draft.selectedSkillIds;
  const local = [
    ...new Map(
      localSkills
        .filter(
          (r) => !r.skillId && !skills.some((s) => s.skillName === r.skillName),
        )
        .map((r) => [r.skillName, r]),
    ).values(),
  ];
  function toggle(id: string) {
    onChange({
      ...draft,
      selectedSkillIds: selected.includes(id)
        ? selected.filter((v) => v !== id)
        : [...selected, id],
    });
  }
  const search = query.trim().toLocaleLowerCase();
  const catalogRows = skills
    .filter((skill) =>
      [
        skill.displayName,
        skill.skillName,
        departmentName(skill.owner.departmentPath),
        skill.owner.name,
        skill.currentVersion.uploadedBy.name,
      ]
        .join(" ")
        .toLocaleLowerCase()
        .includes(search),
    )
    .sort(
      (left, right) =>
        Number(right.id === draft.justAddedSkillId) -
        Number(left.id === draft.justAddedSkillId),
    );
  const localRows = local.filter((record) =>
    [record.displayName, record.skillName, record.skillDescription]
      .join(" ")
      .toLocaleLowerCase()
      .includes(search),
  );
  const saveLabel = isEdit ? "保存修改" : "创建部门包";
  return (
    <Modal
      className="dp-pack-editor"
      title={
        <>
          <span className="dp-pack-heading">
            {isEdit ? "编辑部门包" : "创建部门包"}
          </span>
          <span className="dp-pack-subtitle">
            {isEdit
              ? "增删包内 Skill 或更新说明；修改清单不会卸载同事本机已有文件。"
              : "勾选广场已有 Skill，或直接上传新 Skill 加入当前部门包。"}
          </span>
        </>
      }
      visible
      width={860}
      onCancel={onClose}
      maskClosable={!busy}
      closeOnEsc={!busy}
      footer={
        <div className="dp-pack-footer">
          <div className="dp-pack-footer-note">
            {isEdit && onDelete && (
              <button
                className="dp-pack-button dp-pack-danger"
                disabled={busy}
                onClick={onDelete}
              >
                <AppIcon name="trash" size={14} />
                删除部门包
              </button>
            )}
            <span>
              {isEdit
                ? "保存后立即对全员生效。"
                : "发布后全员可见，按部门筛选。"}
            </span>
          </div>
          <div className="dp-pack-footer-actions">
            <button
              className="dp-pack-button"
              disabled={busy}
              onClick={onClose}
            >
              取消
            </button>
            <button
              className="dp-pack-button dp-pack-primary"
              disabled={
                busy ||
                !draft.name.trim() ||
                !selected.length ||
                !draft.departmentName
              }
              onClick={onSave}
            >
              {busy
                ? "保存中…"
                : `${saveLabel}${selected.length ? `（${selected.length} 个）` : ""}`}
            </button>
          </div>
        </div>
      }
    >
      <div className="dp-pack-create-body">
        <section className="dp-pack-form-side" aria-label="基本信息">
          <div className="dp-pack-step-title">
            <span>1</span>基本信息
          </div>
          <label className="dp-pack-field">
            部门包名称 <span className="dp-pack-required">*</span>
            <input
              required
              disabled={busy}
              value={draft.name}
              maxLength={32}
              onChange={(event) =>
                onChange({ ...draft, name: event.target.value })
              }
              placeholder="如：AI部 · 新人入门包"
            />
          </label>
          <label className="dp-pack-field">
            所属部门（自动按当前账号归属）
            <input disabled value={draft.departmentName} />
          </label>
          <label className="dp-pack-field">
            一句话说明
            <textarea
              disabled={busy}
              maxLength={500}
              value={draft.description}
              placeholder="说明适合哪类同事、能做什么。"
              onChange={(event) =>
                onChange({ ...draft, description: event.target.value })
              }
            />
          </label>
          <aside className="dp-pack-hint">
            <strong>
              <AppIcon name="info" size={14} />
              本部门可管理
            </strong>
            {draft.departmentName}的同事及管理员可以编辑或删除此包；如果缺某个
            Skill，可点右侧「上传新 Skill」，发完自动回到这里勾选。
          </aside>
        </section>
        <section className="dp-pack-picker-side" aria-label="选择包内 Skill">
          <div className="dp-pack-picker-heading">
            <div className="dp-pack-step-title">
              <span>2</span>选择包内 Skill
            </div>
            <div className="dp-pack-picker-actions">
              <span className="dp-pack-count" aria-live="polite">
                已选 {selected.length} 个
              </span>
              <button
                className="dp-pack-button dp-pack-small dp-pack-soft"
                disabled={busy}
                onClick={() => onUpload()}
              >
                <AppIcon name="plus" size={14} />
                上传新 Skill
              </button>
            </div>
          </div>
          <div className="dp-pack-tabs" role="tablist" aria-label="Skill 来源">
            {(
              [
                ["catalog", "广场已有", skills.length],
                ["local", "本机未上传", local.length],
              ] as const
            ).map(([value, label, count]) => (
              <button
                key={value}
                type="button"
                role="tab"
                id={`${pickerId}-${value}`}
                aria-selected={tab === value}
                aria-controls={`${pickerId}-panel`}
                className={`dp-pack-tab ${tab === value ? "active" : ""}`}
                onClick={() => setTab(value)}
              >
                {label}
                <span>{loading ? "…" : count}</span>
              </button>
            ))}
          </div>
          <label className="dp-pack-search">
            <AppIcon name="search" size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={
                tab === "catalog"
                  ? "搜索 Skill 名称、部门或作者…"
                  : "搜索本机 Skill 名称或说明…"
              }
              aria-label="搜索包内 Skill"
            />
          </label>
          <div
            className="dp-pack-picker-list"
            role="tabpanel"
            id={`${pickerId}-panel`}
            aria-labelledby={`${pickerId}-${tab}`}
          >
            {loading ? (
              <div className="dp-pack-empty" role="status">
                正在加载 Skill…
              </div>
            ) : error ? (
              <div className="dp-pack-empty" role="alert">
                {error}
              </div>
            ) : tab === "catalog" ? (
              catalogRows.length ? (
                catalogRows.map((skill) => (
                  <label
                    className={`dp-pack-picker-item ${skill.id === draft.justAddedSkillId ? "just-added" : ""}`}
                    key={skill.id}
                  >
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={selected.includes(skill.id)}
                      onChange={() => toggle(skill.id)}
                    />
                    <span className="dp-pack-item-info">
                      <strong>{skill.displayName}</strong>
                      {skill.id === draft.justAddedSkillId && (
                        <span className="dp-pack-new">{selected.includes(skill.id) ? "刚上传 · 已自动勾选" : "刚上传"}</span>
                      )}
                      <small>
                        {skill.currentVersion.uploadedBy.name ||
                          skill.owner.name}{" "}
                        发布 · v{skill.currentVersion.version}
                      </small>
                    </span>
                    <span className="dp-pack-department">
                      {departmentName(skill.owner.departmentPath) ||
                        "未设置部门"}
                    </span>
                  </label>
                ))
              ) : (
                <div className="dp-pack-empty">
                  <p>
                    {query.trim()
                      ? `广场里还没有找到「${query.trim()}」`
                      : "广场暂无可加入的 Skill。"}
                  </p>
                  <button
                    className="dp-pack-button dp-pack-small dp-pack-primary"
                    disabled={busy}
                    onClick={() => onUpload()}
                  >
                    <AppIcon name="upload" size={14} />
                    上传新 Skill 并加入包
                  </button>
                </div>
              )
            ) : localRows.length ? (
              localRows.map((record) => (
                <div
                  className="dp-pack-picker-item dp-pack-local-item"
                  key={record.id}
                >
                  <span className="dp-pack-item-info">
                    <strong>{record.displayName}</strong>
                    <small>{record.skillDescription || record.skillName}</small>
                    <small className="dp-pack-source-path">
                      {record.resolvedPath || record.installPath}
                    </small>
                  </span>
                  <button
                    className="dp-pack-button dp-pack-small dp-pack-primary"
                    disabled={busy}
                    onClick={() => onUpload(record)}
                  >
                    <AppIcon name="upload" size={14} />
                    上传并加入
                  </button>
                </div>
              ))
            ) : (
              <div className="dp-pack-empty">
                <p>
                  {query.trim()
                    ? "没有找到匹配的本机 Skill。"
                    : "本机暂无未上传的 Skill。"}
                </p>
                <button
                  className="dp-pack-button dp-pack-small dp-pack-soft"
                  disabled={busy}
                  onClick={() => onUpload()}
                >
                  <AppIcon name="upload" size={14} />
                  手动选择文件上传
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </Modal>
  );
}
