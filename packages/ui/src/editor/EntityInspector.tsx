import { useEffect, useState } from "react";
import {
  addColumn,
  deriveCardinality,
  entityCardSize,
  entityNaturalKey,
  moveColumn,
  removeColumn,
  renameColumn,
  renameEntity,
  setCardinality,
  setFkRefs,
  updateColumn,
  type CommitOptions,
  type DiagramDoc,
  type DiagramEdge,
  type DiagramNode,
  type DocRecipe,
  type EntityData,
  type FkRef
} from "@drawit/core";

export function EntityInspector({
  doc,
  node,
  onCommit,
  onNotice
}: {
  doc: DiagramDoc;
  node: DiagramNode;
  onCommit: (recipe: DocRecipe, options?: CommitOptions) => void;
  onNotice: (message: string, error?: boolean) => void;
}): JSX.Element {
  const entity = node.data as unknown as EntityData;
  const [tableDraft, setTableDraft] = useState(node.text);
  const [schemaDraft, setSchemaDraft] = useState(entity.schema ?? "");

  useEffect(() => {
    setTableDraft(node.text);
    setSchemaDraft(entity.schema ?? "");
  }, [node.id, node.text, entity.schema]);

  const commitRename = () => {
    const next = { schema: schemaDraft.trim() || undefined, table: tableDraft.trim() };
    if (!next.table) {
      onNotice("表名不能为空", true);
      setTableDraft(node.text);
      return;
    }
    const key = entityNaturalKey(next);
    if (doc.structure.nodes.some((item) => item.id !== node.id && item.id === key)) {
      onNotice(`已存在同名实体：${key}`, true);
      setTableDraft(entity.table);
      setSchemaDraft(entity.schema ?? "");
      return;
    }
    onCommit((draft) => renameEntity(draft, node.id, next));
  };

  const columns = entity.columns ?? [];
  const size = entityCardSize(node);

  return (
    <aside className="inspector">
      <div className="insp-head">
        实体属性 <span className="chip">数据模型</span>
      </div>

      <div className="field">
        <div className="f-label">表名</div>
        <input
          className="input"
          value={tableDraft}
          onChange={(event) => setTableDraft(event.target.value)}
          onBlur={commitRename}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              setTableDraft(entity.table);
              setSchemaDraft(entity.schema ?? "");
              event.currentTarget.blur();
            }
          }}
        />
      </div>

      <div className="field">
        <div className="f-label">schema</div>
        <input
          className="input"
          value={schemaDraft}
          placeholder="无 schema"
          onChange={(event) => setSchemaDraft(event.target.value)}
          onBlur={commitRename}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              setSchemaDraft(entity.schema ?? "");
              event.currentTarget.blur();
            }
          }}
        />
      </div>

      <div className="field">
        <div className="f-label">
          字段 {columns.length} 个
          <span className="f-hint">宽 {Math.round(size.w)} · 高 {Math.round(size.h)}</span>
        </div>
        <div className="entity-table-editor">
          {columns.map((column, index) => (
            <div className="entity-table-row" key={`${column.name}-${index}`}>
              <input
                className="input"
                defaultValue={column.name}
                key={`name-${column.name}`}
                onBlur={(event) => {
                  const value = event.target.value.trim();
                  if (!value) {
                    onNotice("字段名不能为空", true);
                    event.target.value = column.name;
                    return;
                  }
                  if (columns.some((item, i) => i !== index && item.name === value)) {
                    onNotice(`字段名已存在：${value}`, true);
                    event.target.value = column.name;
                    return;
                  }
                  if (value !== column.name) {
                    onCommit((draft) => renameColumn(draft, node.id, index, value));
                  }
                }}
              />
              <input
                className="input"
                defaultValue={column.type}
                key={`type-${column.type}`}
                onBlur={(event) => {
                  const value = event.target.value.trim() || "varchar(255)";
                  if (value === column.type) return;
                  let notes: string[] = [];
                  onCommit((draft) => {
                    notes = updateColumn(draft, node.id, index, { type: value });
                  });
                  notes.forEach((note) => onNotice(note));
                }}
              />
              <div className="entity-flags">
                <label title="主键">
                  <input
                    type="checkbox"
                    checked={Boolean(column.pk)}
                    onChange={(event) =>
                      onCommit((draft) =>
                        updateColumn(draft, node.id, index, {
                          pk: event.target.checked,
                          ...(event.target.checked ? { nullable: false } : {})
                        })
                      )
                    }
                  />
                  PK
                </label>
                <label title="唯一">
                  <input
                    type="checkbox"
                    checked={Boolean(column.unique)}
                    onChange={(event) =>
                      onCommit((draft) =>
                        updateColumn(draft, node.id, index, { unique: event.target.checked })
                      )
                    }
                  />
                  UQ
                </label>
                <label title="非空">
                  <input
                    type="checkbox"
                    checked={column.nullable === false}
                    onChange={(event) =>
                      onCommit((draft) =>
                        updateColumn(draft, node.id, index, {
                          nullable: event.target.checked ? false : undefined
                        })
                      )
                    }
                  />
                  NN
                </label>
                <button
                  type="button"
                  className="icon-mini"
                  title="上移"
                  disabled={index === 0}
                  onClick={() => onCommit((draft) => moveColumn(draft, node.id, index, index - 1))}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="icon-mini"
                  title="下移"
                  disabled={index === columns.length - 1}
                  onClick={() => onCommit((draft) => moveColumn(draft, node.id, index, index + 1))}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="icon-mini danger"
                  title="删除字段"
                  onClick={() => onCommit((draft) => removeColumn(draft, node.id, index))}
                >
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="btn small"
          style={{ marginTop: 8 }}
          onClick={() => onCommit((draft) => addColumn(draft, node.id))}
        >
          + 添加字段
        </button>
      </div>

      <div className="divider" />
      <div className="note">
        卡片内联编辑与这里的表格是同一份数据。表名与字段改名会同步迁移外键映射与布局位置。
      </div>
    </aside>
  );
}

export function FkMappingEditor({
  doc,
  edge,
  onCommit,
  onNotice
}: {
  doc: DiagramDoc;
  edge: DiagramEdge;
  onCommit: (recipe: DocRecipe, options?: CommitOptions) => void;
  onNotice?: (message: string, error?: boolean) => void;
}): JSX.Element {
  const child = doc.structure.nodes.find((node) => node.id === edge.from.node);
  const parent = doc.structure.nodes.find((node) => node.id === edge.to.node);
  const childData = child?.data as unknown as EntityData | undefined;
  const parentData = parent?.data as unknown as EntityData | undefined;
  const derived = deriveCardinality(doc, edge);
  const current = edge.cardinality ?? derived;
  const refs = edge.fkRefs ?? [];

  const updateRefs = (next: FkRef[]) => onCommit((draft) => setFkRefs(draft, edge.id, next));

  const addMapping = () => {
    const childColumn = childData?.columns.find(
      (column) => !refs.some((ref) => ref.fromColumn === column.name)
    );
    const parentColumn = parentData?.columns.find(
      (column) => !refs.some((ref) => ref.toColumn === column.name)
    );
    updateRefs([
      ...refs,
      { fromColumn: childColumn?.name ?? "", toColumn: parentColumn?.name ?? "" }
    ]);
  };

  if (!childData || !parentData) {
    return <div className="note">连线端点不是实体，无法维护外键映射。</div>;
  }

  return (
    <div className="fk-editor">
      <div className="f-label">基数</div>
      <div className="fk-auto-row">
        <span className="note" style={{ margin: 0 }}>
          自动推导 {derived} · 当前 {current}
        </span>
        {edge.cardinality ? (
          <button
            type="button"
            className="btn small"
            onClick={() => onCommit((draft) => setCardinality(draft, edge.id, null))}
          >
            恢复自动
          </button>
        ) : null}
      </div>
      <div className="seg">
        {(["1:N", "1:1"] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={current === value ? "on" : ""}
            onClick={() =>
              onCommit((draft) =>
                setCardinality(draft, edge.id, edge.cardinality === value ? null : value)
              )
            }
          >
            {value}
          </button>
        ))}
      </div>
      {edge.cardinality ? (
        <div className="note">已手动覆盖基数，字段约束变化不再自动更新基数。</div>
      ) : null}

      <div className="divider" />
      <div className="f-label">字段映射</div>
      {refs.length === 0 ? (
        <div className="note warn">尚无字段映射，导出时不会生成外键约束。</div>
      ) : null}
      {refs.map((ref, index) => (
        <div className="fk-ref-row" key={`${ref.fromColumn}-${ref.toColumn}-${index}`}>
          <select
            className="input"
            value={ref.fromColumn}
            onChange={(event) => {
              const next = refs.slice();
              next[index] = { ...ref, fromColumn: event.target.value };
              updateRefs(next);
            }}
          >
            <option value="">选择子表字段</option>
            {childData.columns.map((column) => (
              <option key={column.name} value={column.name}>
                {column.name}
              </option>
            ))}
          </select>
          <span className="fk-arrow">→</span>
          <select
            className="input"
            value={ref.toColumn}
            onChange={(event) => {
              const next = refs.slice();
              next[index] = { ...ref, toColumn: event.target.value };
              updateRefs(next);
            }}
          >
            <option value="">选择父表字段</option>
            {parentData.columns.map((column) => (
              <option key={column.name} value={column.name}>
                {column.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="icon-mini danger"
            title="删除映射"
            onClick={() => updateRefs(refs.filter((_, i) => i !== index))}
          >
            ×
          </button>
        </div>
      ))}
      <button type="button" className="btn small" style={{ marginTop: 6 }} onClick={addMapping}>
        + 添加映射
      </button>
      <div className="note">
        子表 {childData.table} → 父表 {parentData.table}。映射为空时连线保留，但导出不生成约束。
      </div>
    </div>
  );
}
