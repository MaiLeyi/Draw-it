import { useMemo, useState } from "react";
import { entityNodes, type DiagramDoc } from "@drawit/core";

interface EntitySearchProps {
  doc: DiagramDoc;
  onClose: () => void;
  onLocate: (nodeId: string) => void;
}

export function EntitySearch({ doc, onClose, onLocate }: EntitySearchProps): JSX.Element {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const entities = useMemo(() => entityNodes(doc), [doc]);
  const results = useMemo(() => {
    const value = query.trim().toLowerCase();
    return entities
      .filter((node) => !value || node.data.table.toLowerCase().includes(value))
      .slice(0, 12);
  }, [entities, query]);

  const locate = (id: string) => {
    onLocate(id);
    onClose();
  };

  return (
    <div className="entity-search" role="dialog">
      <input
        autoFocus
        className="input entity-search-input"
        placeholder="查找表名（输入即过滤）"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((value) => Math.min(results.length - 1, value + 1));
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((value) => Math.max(0, value - 1));
          }
          if (event.key === "Enter" && results[active]) {
            event.preventDefault();
            locate(results[active].id);
          }
        }}
      />
      <div className="entity-search-list">
        {results.length === 0 ? (
          <div className="entity-search-empty">没有匹配的表</div>
        ) : (
          results.map((node, index) => (
            <button
              key={node.id}
              type="button"
              className={`entity-search-item ${index === active ? "on" : ""}`}
              onPointerEnter={() => setActive(index)}
              onClick={() => locate(node.id)}
            >
              <span className="entity-search-name">
                {node.data.schema ? `${node.data.schema}.` : ""}
                {node.data.table}
              </span>
              <span className="entity-search-count">{node.data.columns.length} 字段</span>
            </button>
          ))
        )}
      </div>
      <div className="entity-search-foot">
        <span>↑↓ 选择 · Enter 定位 · Esc 关闭</span>
      </div>
    </div>
  );
}
