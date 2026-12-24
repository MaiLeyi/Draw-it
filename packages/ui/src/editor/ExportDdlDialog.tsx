import { useMemo, useState } from "react";
import { docDialect, docDefaultSchema, type DiagramDoc, type Dialect } from "@drawit/core";
import { generateDdl } from "@drawit/convert";
import { IconClose } from "../icons";

interface ExportDdlDialogProps {
  doc: DiagramDoc;
  onClose: () => void;
  onCopy: (sql: string) => void;
  onSave: (sql: string, title: string) => Promise<void>;
  onLocateNode: (nodeId: string) => void;
  onFkMapping: (edgeId: string) => void;
}

export function ExportDdlDialog({
  doc,
  onClose,
  onCopy,
  onSave,
  onLocateNode,
  onFkMapping
}: ExportDdlDialogProps): JSX.Element {
  const [dialect, setDialect] = useState<Dialect>(docDialect(doc));
  const [includeIndexes, setIncludeIndexes] = useState(true);
  const [includeComments, setIncludeComments] = useState(true);
  const [includeTableOptions, setIncludeTableOptions] = useState(true);
  const [targetSchema, setTargetSchema] = useState(docDefaultSchema(doc) ?? "");
  const [saving, setSaving] = useState(false);

  const generated = useMemo(
    () =>
      generateDdl(doc, {
        dialect,
        includeIndexes,
        includeComments,
        includeTableOptions,
        targetSchema: targetSchema.trim() || undefined
      }),
    [doc, dialect, includeIndexes, includeComments, includeTableOptions, targetSchema]
  );

  const blocking = generated.hints.some((hint) => hint.level === "blocking");
  const lineCount = generated.sql.split("\n").length;

  return (
    <div className="overlay">
      <div className="modal ddl-modal" role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>导出 DDL</h2>
          <span className="chip muted">{dialect === "mysql" ? "MySQL" : "PostgreSQL"}</span>
          <span className="spacer" />
          <button type="button" className="close" onClick={onClose} aria-label="关闭">
            <IconClose />
          </button>
        </div>

        <div className="ddl-body">
          <div className="ddl-pane ddl-options">
            <div className="field">
              <div className="f-label">方言</div>
              <div className="seg">
                {(["postgresql", "mysql"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={dialect === value ? "on" : ""}
                    onClick={() => setDialect(value)}
                  >
                    {value === "mysql" ? "MySQL" : "PostgreSQL"}
                  </button>
                ))}
              </div>
              <div className="note">切换方言只改变语法外壳，类型字符串原样输出。</div>
            </div>

            <div className="field">
              <div className="f-label">目标 schema</div>
              <input
                className="input"
                value={targetSchema}
                placeholder="留空表示不加前缀"
                onChange={(event) => setTargetSchema(event.target.value)}
              />
              <div className="note">只补齐没有 schema 的实体，不会重写实体已有的 schema。</div>
            </div>

            <label className="pop-check">
              <input
                type="checkbox"
                checked={includeIndexes}
                onChange={(event) => setIncludeIndexes(event.target.checked)}
              />
              包含索引
            </label>
            <label className="pop-check">
              <input
                type="checkbox"
                checked={includeComments}
                onChange={(event) => setIncludeComments(event.target.checked)}
              />
              包含注释
            </label>
            <label className="pop-check">
              <input
                type="checkbox"
                checked={includeTableOptions}
                onChange={(event) => setIncludeTableOptions(event.target.checked)}
              />
              包含表选项
            </label>

            <div className="divider" />
            <div className="f-label">提示清单 {generated.hints.length > 0 ? `(${generated.hints.length})` : ""}</div>
            {generated.hints.length === 0 ? (
              <div className="note">没有发现需要提示的问题。</div>
            ) : (
              <ul className="ddl-hints">
                {generated.hints.map((hint, index) => (
                  <li key={index} className={hint.level === "blocking" ? "blocking" : ""}>
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        if (hint.nodeId) onLocateNode(hint.nodeId);
                        else if (hint.edgeId) onFkMapping(hint.edgeId);
                      }}
                    >
                      {hint.message}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {blocking ? (
              <div className="note warn">
                存在阻断级问题：仍可复制预览内容，但「另存为」已禁用。
              </div>
            ) : null}
          </div>

          <div className="ddl-pane ddl-preview">
            <div className="ddl-preview-head">
              <div className="pop-title">预览</div>
              <span className="ddl-counts">
                {generated.stats.tables} 张表 · {lineCount} 行
              </span>
            </div>
            <div className="note">预览只读；复制后可在任意编辑器中修改。</div>
            <pre className="ddl-code">{generated.sql || "-- 当前文档没有可导出的表"}</pre>
          </div>
        </div>

        <div className="modal-foot">
          <span className="hint">
            {dialect === "mysql" ? "标识符使用反引号" : "标识符使用双引号，注释走 COMMENT ON"}
          </span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
          <button
            type="button"
            className="btn"
            disabled={!generated.sql}
            onClick={() => onCopy(generated.sql)}
          >
            复制
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={blocking || saving || !generated.sql}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(generated.sql, doc.title);
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "保存中…" : "另存为 .sql"}
          </button>
        </div>
      </div>
    </div>
  );
}
