import { useEffect, useMemo, useRef, useState } from "react";
import {
  docDialect,
  type DiagramDoc,
  type Dialect
} from "@drawit/core";
import { diffImport, parseDdl, type SqlImportResult } from "@drawit/convert";
import { IconClose } from "../icons";

export interface ImportApplyOptions {
  removeMissing: boolean;
  removeKeys: string[];
  keepLocal: string[];
  unrecognized: string[];
  dropUnrecognized: boolean;
  dialect: Dialect;
  result: SqlImportResult;
}

interface ImportDdlDialogProps {
  doc: DiagramDoc;
  initialText?: string;
  targetIsNewDoc?: boolean;
  onClose: () => void;
  onApply: (options: ImportApplyOptions) => void;
}

export function ImportDdlDialog({
  doc,
  initialText,
  targetIsNewDoc = false,
  onClose,
  onApply
}: ImportDdlDialogProps): JSX.Element {
  const [text, setText] = useState(initialText ?? "");
  const [dialect, setDialect] = useState<"auto" | Dialect>("auto");
  const [result, setResult] = useState<SqlImportResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [replaceMode, setReplaceMode] = useState(false);
  const [keepLocal, setKeepLocal] = useState<Set<string>>(new Set());
  const [removeKeys, setRemoveKeys] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showUnrecognized, setShowUnrecognized] = useState(false);
  const [dropUnrecognized, setDropUnrecognized] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const workerBrokenRef = useRef(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL("./sql-worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (
        event: MessageEvent<{ id: number; ok: boolean; result?: SqlImportResult; error?: string }>
      ) => {
        const payload = event.data;
        if (payload.id !== requestIdRef.current) return;
        setParsing(false);
        if (payload.ok && payload.result) setResult(payload.result);
        else setParseError(payload.error ?? "解析失败");
      };
      worker.onerror = () => {
        workerBrokenRef.current = true;
        worker?.terminate();
        workerRef.current = null;
        setParsing(false);
      };
      workerRef.current = worker;
    } catch {
      workerBrokenRef.current = true;
    }
    return () => {
      worker?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    setResult(null);
    setParseError(null);
    if (!text.trim()) {
      setParsing(false);
      return undefined;
    }
    setParsing(true);
    const timer = window.setTimeout(() => {
      const options = {
        dialect,
        documentDialect: docDialect(doc),
        defaultSchema:
          typeof doc.meta?.defaultSchema === "string" ? doc.meta.defaultSchema : undefined
      };
      const id = requestIdRef.current + 1;
      requestIdRef.current = id;
      if (workerRef.current && !workerBrokenRef.current) {
        workerRef.current.postMessage({ id, text, options });
        return;
      }
      // Worker 不可用时回退主线程
      try {
        const parsed = parseDdl(text, options);
        if (requestIdRef.current === id) setResult(parsed);
      } catch (caught) {
        setParseError((caught as Error).message);
      } finally {
        setParsing(false);
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [text, dialect, doc]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const diff = useMemo(() => {
    if (!result) return null;
    return diffImport(doc, result.tables);
  }, [doc, result]);

  const blocking = result?.blocking[0];
  const hasChanges = Boolean(diff && diff.total.added + diff.total.updated + diff.total.removed > 0);
  const applyDisabled = !result || Boolean(blocking) || !hasChanges;

  const toggle = (set: Set<string>, value: string, updater: (next: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    updater(next);
  };

  const apply = () => {
    if (!result || !diff) return;
    if (replaceMode && !confirming) {
      setConfirming(true);
      return;
    }
    onApply({
      removeMissing: replaceMode,
      removeKeys: Array.from(removeKeys),
      keepLocal: Array.from(keepLocal),
      unrecognized: result.unrecognized.map((item) => item.text),
      dropUnrecognized,
      dialect: result.dialect,
      result
    });
  };

  return (
    <div className="overlay">
      <div className="modal ddl-modal" role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>导入 DDL</h2>
          <span className="chip muted">粘贴 → 预览 → 应用</span>
          <span className="spacer" />
          <button type="button" className="close" onClick={onClose} aria-label="关闭">
            <IconClose />
          </button>
        </div>

        {targetIsNewDoc ? (
          <div className="ddl-target-banner">
            当前是通用文档：应用后会新建一个数据库图文档，当前文档不会被修改。
          </div>
        ) : null}

        <div className="ddl-body">
          <div className="ddl-pane">
            <div className="ddl-toolbar">
              <div className="seg">
                {(["auto", "mysql", "postgresql"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={dialect === value ? "on" : ""}
                    onClick={() => setDialect(value)}
                  >
                    {value === "auto" ? "自动识别" : value === "mysql" ? "MySQL" : "PostgreSQL"}
                  </button>
                ))}
              </div>
              <span className="ddl-stat">
                {result
                  ? `${result.dialect === "mysql" ? "MySQL" : "PostgreSQL"} · ${
                      result.stats.statements
                    } 条语句 · ${result.tables.length} 张表`
                  : text.trim()
                    ? parsing
                      ? "解析中…"
                      : parseError
                        ? "解析失败"
                        : "等待解析"
                    : "等待粘贴"}
              </span>
            </div>
            <textarea
              className="ddl-textarea"
              autoFocus
              spellCheck={false}
              value={text}
              placeholder="把 CREATE TABLE 语句粘贴到这里，停止输入 500ms 后自动解析。"
              onChange={(event) => setText(event.target.value)}
            />
            {parseError ? (
              <div className="error-banner ddl-error">{parseError}</div>
            ) : null}
            {blocking ? (
              <div className="error-banner ddl-error">
                第 {blocking.line} 行：{blocking.message}
                <code>{blocking.snippet}</code>
              </div>
            ) : null}
            {result && result.errors.length > 1 ? (
              <div className="note warn">
                另有 {result.errors.length - 1} 条语句解析失败，已保留原文。
              </div>
            ) : null}
            {result && result.unrecognized.length > 0 ? (
              <div className="ddl-unrecognized">
                <button
                  type="button"
                  className="link"
                  onClick={() => setShowUnrecognized((value) => !value)}
                >
                  {result.unrecognized.length} 条语句未能识别，已原样保留，导出时回填
                  {showUnrecognized ? "（收起）" : "（展开）"}
                </button>
                {showUnrecognized ? (
                  <>
                    <ul className="ddl-raw-list">
                      {result.unrecognized.map((item, index) => (
                        <li key={`${item.line}-${index}`}>
                          <span className="ddl-raw-line">L{item.line}</span>
                          <span>{item.reason}</span>
                          <code>{item.text.slice(0, 160)}</code>
                        </li>
                      ))}
                    </ul>
                    <label className="pop-check">
                      <input
                        type="checkbox"
                        checked={dropUnrecognized}
                        onChange={(event) => setDropUnrecognized(event.target.checked)}
                      />
                      丢弃这些片段（可撤销）
                    </label>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="ddl-pane ddl-preview">
            <div className="ddl-preview-head">
              <div className="pop-title">差异预览</div>
              {diff ? (
                <span className="ddl-counts">
                  新增 {diff.total.added} · 更新 {diff.total.updated} · 删除 {diff.total.removed}
                </span>
              ) : null}
            </div>
            <label className="pop-check">
              <input
                type="checkbox"
                checked={replaceMode}
                onChange={(event) => {
                  setReplaceMode(event.target.checked);
                  setConfirming(false);
                }}
              />
              替换现有结构（DDL 中不存在的表将被删除）
            </label>
            {!diff ? (
              <div className="ddl-empty">粘贴 SQL 后，这里会列出新增、变更与消失的表。</div>
            ) : !hasChanges ? (
              <div className="ddl-empty">与当前文档一致，没有需要应用的变化。</div>
            ) : (
              <div className="ddl-diff">
                {(["added", "changed", "removed"] as const).map((status) => {
                  const list = diff[status];
                  if (list.length === 0) return null;
                  return (
                    <div className="ddl-group" key={status}>
                      <div className="ddl-group-head">
                        {status === "added" ? "新增" : status === "changed" ? "变更" : "消失"}
                        <span className="chip muted">{list.length}</span>
                      </div>
                      {list.map((item) => (
                        <div className={`ddl-row ddl-row-${status}`} key={`${status}-${item.key}`}>
                          <button
                            type="button"
                            className="ddl-row-head"
                            onClick={() =>
                              toggle(expanded, item.key, (next) => setExpanded(next))
                            }
                          >
                            <span className="ddl-table">
                              {item.schema ? `${item.schema}.` : ""}
                              {item.table}
                            </span>
                            <span className="ddl-columns">
                              {item.columnsBefore} → {item.columnsAfter}
                            </span>
                            <span className="ddl-summary">{item.summary.slice(0, 3).join(" · ")}</span>
                          </button>
                          <div className="ddl-row-actions">
                            {status === "changed" ? (
                              <label className="pop-check">
                                <input
                                  type="checkbox"
                                  checked={keepLocal.has(item.key)}
                                  onChange={() =>
                                    toggle(keepLocal, item.key, (next) => setKeepLocal(next))
                                  }
                                />
                                保留本地
                              </label>
                            ) : null}
                            {status === "removed" ? (
                              <label className="pop-check">
                                <input
                                  type="checkbox"
                                  checked={removeKeys.has(item.key) || replaceMode}
                                  disabled={replaceMode}
                                  onChange={() =>
                                    toggle(removeKeys, item.key, (next) => setRemoveKeys(next))
                                  }
                                />
                                删除这张表
                              </label>
                            ) : null}
                          </div>
                          {expanded.has(item.key) ? (
                            <ul className="ddl-details">
                              {item.details.map((detail, index) => (
                                <li key={index}>{detail}</li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
            {confirming ? (
              <div className="error-banner ddl-confirm">
                将删除 {diff?.removed.length ?? 0} 张 DDL 中不存在的表，确认应用？
                <span className="spacer" />
                <button type="button" className="btn small" onClick={() => setConfirming(false)}>
                  取消
                </button>
                <button type="button" className="btn small primary" onClick={apply}>
                  确认应用
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="modal-foot">
          <span className="hint">
            {result && result.unrecognized.length > 0
              ? `${result.unrecognized.length} 条语句未能识别，已原样保留`
              : "应用后可整体撤销一次"}
          </span>
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn primary" disabled={applyDisabled} onClick={apply}>
            {targetIsNewDoc ? "新建并应用" : "应用"}
            {diff ? `（新增 ${diff.total.added} · 更新 ${diff.total.updated}）` : ""}
          </button>
        </div>
      </div>
    </div>
  );
}
