import { memo, useCallback, useEffect, useRef, useState } from "react";
import { NodeResizer, type NodeProps } from "@xyflow/react";
import {
  addColumn,
  columnCategory,
  ENTITY_HEADER_HEIGHT,
  ENTITY_MAX_WIDTH,
  ENTITY_MIN_WIDTH,
  entityCardSize,
  entityNaturalKey,
  isNumericType,
  moveColumn,
  removeColumn,
  updateColumn,
  type Column,
  type EntityData
} from "@drawit/core";
import type { CSSProperties } from "react";
import type { FlowNode } from "./types";

const SIDES = ["top", "right", "bottom", "left"] as const;

type EditField = "name" | "type" | "default";

interface EditState {
  row: number;
  field: EditField;
  value: string;
}

interface MenuState {
  x: number;
  y: number;
  row: number | null;
}

const FIELD_ORDER: EditField[] = ["name", "type", "default"];

function columnBadges(data: EntityData, column: Column): string[] {
  const badges: string[] = [];
  if (column.pk) badges.push("PK");
  if (column.unique) badges.push("UQ");
  if (column.nullable === false && !column.pk) badges.push("NOT NULL");
  if (column.autoIncrement) badges.push("AUTO");
  return badges;
}

function typeCategoryClass(type: string): string {
  return `entity-type-cat-${columnCategory(type)}`;
}

function EntityNodeInner({ id, data, selected }: NodeProps<FlowNode>): JSX.Element {
  const entity = data.node.data as unknown as EntityData;
  const [edit, setEdit] = useState<EditState | null>(null);
  const [tableEdit, setTableEdit] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<number | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [hovered, setHovered] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const dragRowRef = useRef<number | null>(null);
  const skipBlurRef = useRef(false);
  const cancelEditRef = useRef(false);
  const cancelTableRef = useRef(false);

  const size = entityCardSize({ data: data.node.data, size: data.node.size });
  const columns = entity.columns ?? [];
  const fkSet = new Set(data.fkColumns);

  useEffect(() => {
    if (!selected) {
      setSelectedRow(null);
      setMenu(null);
    }
  }, [selected]);

  useEffect(() => {
    if (!menu) return undefined;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);

  const notice = useCallback((message: string) => data.onNotice(message), [data]);

  const commitCell = useCallback(
    (current: EditState): boolean => {
      if (current.field === "name") {
        if (!data.onRenameColumn(id, current.row, current.value)) return false;
        return true;
      }
      if (current.field === "type") {
        let notes: string[] = [];
        data.onCommit((draft) => {
          notes = updateColumn(draft, id, current.row, {
            type: current.value.trim() || "varchar(255)"
          });
        });
        notes.forEach((note) => notice(note));
        return true;
      }
      data.onCommit((draft) =>
        updateColumn(draft, id, current.row, {
          defaultValue: current.value.trim() ? current.value : null
        })
      );
      return true;
    },
    [data, id, notice]
  );

  const beginCell = (row: number, field: EditField) => {
    const column = columns[row];
    if (!column) return;
    const value =
      field === "name" ? column.name : field === "type" ? column.type : column.defaultValue ?? "";
    setEdit({ row, field, value });
  };

  const addField = useCallback(() => {
    const at = columns.length;
    data.onCommit((draft) => addColumn(draft, id));
    setEdit({ row: at, field: "name", value: "" });
  }, [columns.length, data, id]);

  const moveTo = (row: number, field: EditField) => {
    if (row >= columns.length) {
      addField();
      return;
    }
    setEdit({ row, field, value: field === "name" ? columns[row].name : field === "type" ? columns[row].type : columns[row].defaultValue ?? "" });
  };

  const finishEdit = (current: EditState, direction: "enter" | "tab" | "escape") => {
    if (direction === "escape") {
      setEdit(null);
      return;
    }
    if (!commitCell(current)) return;
    const index = FIELD_ORDER.indexOf(current.field);
    if (direction === "enter") {
      moveTo(current.row + 1, current.field);
    } else if (index < FIELD_ORDER.length - 1) {
      moveTo(current.row, FIELD_ORDER[index + 1]);
    } else {
      moveTo(current.row + 1, "name");
    }
  };

  /** 键盘推进前先标记，避免元素卸载触发的 blur 重复提交 */
  const advance = (current: EditState, direction: "enter" | "tab") => {
    skipBlurRef.current = true;
    window.setTimeout(() => {
      skipBlurRef.current = false;
    }, 0);
    finishEdit(current, direction);
  };

  const blurEdit = (current: EditState) => {
    if (cancelEditRef.current) {
      cancelEditRef.current = false;
      return;
    }
    if (skipBlurRef.current) return;
    finishEdit(current, "enter");
  };

  const toggle = (row: number, patch: Partial<Column>, message?: string) => {
    if (message) {
      notice(message);
      return;
    }
    let notes: string[] = [];
    data.onCommit((draft) => {
      notes = updateColumn(draft, id, row, patch);
    });
    notes.forEach((note) => notice(note));
  };

  const handleBadge = (row: number, field: "pk" | "unique" | "nullable" | "autoIncrement") => {
    const column = columns[row];
    if (!column) return;
    if (field === "pk") {
      toggle(row, { pk: !column.pk, ...(column.pk ? {} : { nullable: false }) });
      return;
    }
    if (field === "unique") {
      toggle(row, { unique: !column.unique });
      return;
    }
    if (field === "nullable") {
      if (column.pk) {
        notice("主键字段必须非空，请先取消主键");
        return;
      }
      toggle(row, { nullable: column.nullable === false });
      return;
    }
    if (!isNumericType(column.type)) {
      notice(`类型 ${column.type || "空"} 不支持自增`);
      return;
    }
    toggle(row, { autoIncrement: !column.autoIncrement });
  };

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text);
    notice(`已复制${label}`);
  };

  const rowMenu = (event: React.MouseEvent, row: number | null) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: event.clientX, y: event.clientY, row });
    if (row !== null) setSelectedRow(row);
  };

  const runMenu = (action: string) => {
    const row = menu?.row ?? null;
    setMenu(null);
    if (row === null) {
      if (action === "copy-table") copyText(entity.table, "表名");
      if (action === "copy-key") copyText(entityNaturalKey(entity), "自然键");
      return;
    }
    const column = columns[row];
    if (!column) return;
    if (action === "pk") handleBadge(row, "pk");
    if (action === "unique") handleBadge(row, "unique");
    if (action === "nullable") handleBadge(row, "nullable");
    if (action === "auto") handleBadge(row, "autoIncrement");
    if (action === "up" && row > 0) data.onCommit((draft) => moveColumn(draft, id, row, row - 1));
    if (action === "down" && row < columns.length - 1) {
      data.onCommit((draft) => moveColumn(draft, id, row, row + 1));
    }
    if (action === "copy-name") copyText(column.name, "字段名");
    if (action === "copy-column") {
      const next = `${column.name}_copy`;
      let name = next;
      let index = 2;
      while (columns.some((item) => item.name === name)) {
        name = `${next}${index}`;
        index += 1;
      }
      data.onCommit((draft) => addColumn(draft, id, { ...column, name }, row + 1));
    }
    if (action === "delete") {
      data.onCommit((draft) => removeColumn(draft, id, row));
      setSelectedRow(null);
    }
  };

  const onCardKeyDown = (event: React.KeyboardEvent) => {
    if (edit || tableEdit !== null) return;
    if (selectedRow === null) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
      data.onCommit((draft) => removeColumn(draft, id, selectedRow));
      setSelectedRow(null);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedRow(Math.max(0, selectedRow - 1));
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedRow(Math.min(columns.length - 1, selectedRow + 1));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      beginCell(selectedRow, "name");
    }
  };

  const physical = data.viewMode === "physical";
  const engine = entity.raw?.tableOptions?.join(" ").match(/ENGINE\s*=\s*([A-Za-z0-9_]+)/i)?.[1];
  const charset = entity.raw?.tableOptions
    ?.join(" ")
    .match(/CHARSET\s*=\s*([A-Za-z0-9_]+)/i)?.[1];
  const indexCount = entity.raw?.indexes?.length ?? 0;
  const hasComment = (entity.raw?.comments?.length ?? 0) > 0 ||
    columns.some((column) => Boolean(column.comment));
  const footerBadges = [
    engine ? `ENGINE ${engine}` : "",
    charset ? `CHARSET ${charset}` : "",
    indexCount > 0 ? `${indexCount} 索引` : "",
    hasComment ? "有注释" : ""
  ].filter(Boolean);

  const style = {
    "--entity-bg": data.colors.fill,
    "--entity-border": data.colors.stroke,
    "--entity-text": data.colors.text,
    "--entity-line": data.colors.line,
    width: size.w,
    height: size.h,
    background: data.colors.fill,
    borderColor: data.colors.stroke,
    color: data.colors.text
  } as CSSProperties;

  return (
    <div
      ref={cardRef}
      className={[
        "entity-card",
        `entity-view-${data.viewMode}`,
        selected ? "is-selected" : "",
        data.dimmed ? "is-dimmed" : "",
        data.overview ? "is-overview" : ""
      ]
        .filter(Boolean)
        .join(" ")}
      style={style}
      tabIndex={0}
      data-entity-id={id}
      onKeyDown={onCardKeyDown}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onContextMenu={(event) => rowMenu(event, null)}
      onPointerDown={(event) => {
        if ((event.target as HTMLElement).closest("input, textarea, button, .entity-menu")) return;
        setMenu(null);
      }}
    >
      <div
        className="entity-header"
        style={{ height: ENTITY_HEADER_HEIGHT }}
        onDoubleClick={(event) => {
          event.stopPropagation();
          setTableEdit(entity.table);
        }}
        onContextMenu={(event) => rowMenu(event, null)}
      >
        <div className="entity-title">
          {entity.schema ? <span className="entity-schema">{entity.schema}</span> : null}
          {tableEdit !== null ? (
            <input
              className="entity-input entity-table-input nodrag nopan nowheel"
              autoFocus
              value={tableEdit}
              onChange={(event) => setTableEdit(event.target.value)}
              onPointerDown={(event) => event.stopPropagation()}
              onBlur={() => {
                if (cancelTableRef.current) {
                  cancelTableRef.current = false;
                  setTableEdit(null);
                  return;
                }
                const value = tableEdit;
                setTableEdit(null);
                if (value !== null) data.onRenameEntity(id, { schema: entity.schema, table: value });
              }}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Escape") {
                  event.preventDefault();
                  cancelTableRef.current = true;
                  event.currentTarget.blur();
                }
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
          ) : (
            <span className="entity-name">{entity.table}</span>
          )}
        </div>
        <span className="entity-count" title={`${columns.length} 个字段`}>
          {columns.length}
        </span>
      </div>

      <div className="entity-body nodrag nowheel" style={{ height: size.h - ENTITY_HEADER_HEIGHT - 24 }}>
        {data.overview ? (
          <div className="entity-overview-row">{columns.length} 个字段</div>
        ) : columns.length === 0 ? (
          <div className="entity-empty">还没有字段，点击下方添加</div>
        ) : (
          columns.map((column, row) => {
            const isFk = fkSet.has(column.name);
            const badges = physical ? columnBadges(entity, column) : [];
            return (
              <div
                key={`${column.name}-${row}`}
                className={[
                  "entity-row",
                  selectedRow === row ? "is-row-selected" : "",
                  dropIndex === row ? "is-drop-target" : ""
                ]
                  .filter(Boolean)
                  .join(" ")}
                draggable
                onDragStart={(event) => {
                  dragRowRef.current = row;
                  event.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(event) => {
                  if (dragRowRef.current === null) return;
                  event.preventDefault();
                  setDropIndex(row);
                }}
                onDragLeave={() => setDropIndex(null)}
                onDrop={(event) => {
                  event.preventDefault();
                  const from = dragRowRef.current;
                  dragRowRef.current = null;
                  setDropIndex(null);
                  if (from === null || from === row) return;
                  data.onCommit((draft) => moveColumn(draft, id, from, row));
                }}
                onPointerDown={(event) => {
                  if ((event.target as HTMLElement).closest(".entity-cell, button, input")) return;
                  if (event.button !== 0) return;
                  setSelectedRow(row);
                  cardRef.current?.focus();
                }}
                onDoubleClick={(event) => {
                  if ((event.target as HTMLElement).closest(".entity-cell, button, input")) return;
                  beginCell(row, "name");
                }}
                onContextMenu={(event) => rowMenu(event, row)}
              >
                {isFk ? <span className="entity-fk-bar" aria-hidden /> : null}
                <span
                  className="entity-drag-handle"
                  title="拖动调整字段顺序"
                  onPointerDown={(event) => event.stopPropagation()}
                >
                  ⋮⋮
                </span>
                <span className="entity-marks">
                  {!physical ? (
                    <>
                      <button
                        type="button"
                        className={`entity-mark ${column.pk ? "on" : ""}`}
                        title={column.pk ? "点击取消主键" : "点击设为主键"}
                        onClick={() => handleBadge(row, "pk")}
                      >
                        <svg viewBox="0 0 12 12" aria-hidden>
                          <circle cx="3.4" cy="8.6" r="2.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
                          <path d="M4.9 7.1 9.6 2.4M7.8 4.2l1.6 1.6M8.9 3.1l1.6 1.6" fill="none" stroke="currentColor" strokeWidth="1.2" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className={`entity-mark ${isFk ? "on" : ""}`}
                        title="外键字段"
                        onClick={() => notice("外键由连线与映射决定，请在属性面板维护")}
                      >
                        <svg viewBox="0 0 12 12" aria-hidden>
                          <path d="M2 6h7M6.5 3.5 9 6 6.5 8.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
                        </svg>
                      </button>
                    </>
                  ) : (
                    <>
                      {column.pk ? (
                        <button type="button" className="entity-badge pk" title="点击取消主键" onClick={() => handleBadge(row, "pk")}>
                          PK
                        </button>
                      ) : (
                        <button type="button" className="entity-badge ghost" title="点击设为主键" onClick={() => handleBadge(row, "pk")}>
                          PK
                        </button>
                      )}
                      {isFk ? <span className="entity-badge fk">FK</span> : null}
                    </>
                  )}
                </span>

                <span
                  className="entity-cell entity-cell-name"
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                    beginCell(row, "name");
                  }}
                >
                  {edit?.row === row && edit.field === "name" ? (
                    <input
                      className="entity-input nodrag nopan nowheel"
                      autoFocus
                      value={edit.value}
                      onChange={(event) => setEdit({ ...edit, value: event.target.value })}
                      onPointerDown={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === "Enter") {
                          event.preventDefault();
                          advance(edit, "enter");
                        }
                        if (event.key === "Tab") {
                          event.preventDefault();
                          advance(edit, "tab");
                        }
                        if (event.key === "Escape") {
                          event.preventDefault();
                          cancelEditRef.current = true;
                          setEdit(null);
                        }
                      }}
                      onBlur={() => blurEdit(edit)}
                    />
                  ) : (
                    <span className="entity-column-name">{column.name || "未命名字段"}</span>
                  )}
                </span>

                {physical ? (
                  <>
                    <span
                      className="entity-cell entity-cell-type"
                      onDoubleClick={(event) => {
                        event.stopPropagation();
                        beginCell(row, "type");
                      }}
                    >
                      {edit?.row === row && edit.field === "type" ? (
                        <input
                          className="entity-input nodrag nopan nowheel"
                          autoFocus
                          value={edit.value}
                          onChange={(event) => setEdit({ ...edit, value: event.target.value })}
                          onPointerDown={(event) => event.stopPropagation()}
                          onKeyDown={(event) => {
                            event.stopPropagation();
                            if (event.key === "Enter") {
                              event.preventDefault();
                              advance(edit, "enter");
                            }
                            if (event.key === "Tab") {
                              event.preventDefault();
                              advance(edit, "tab");
                            }
                            if (event.key === "Escape") {
                              event.preventDefault();
                              cancelEditRef.current = true;
                              setEdit(null);
                            }
                          }}
                          onBlur={() => blurEdit(edit)}
                        />
                      ) : (
                        <span className={`entity-type ${typeCategoryClass(column.type)}`}>{column.type}</span>
                      )}
                    </span>
                    <span className="entity-badges">
                      {badges
                        .filter((badge) => badge !== "PK")
                        .map((badge) => (
                          <button
                            key={badge}
                            type="button"
                            className={`entity-badge ${
                              badge === "UQ" ? "uq" : badge === "AUTO" ? "auto" : "notnull"
                            }`}
                            title={
                              badge === "UQ"
                                ? "点击取消唯一约束"
                                : badge === "AUTO"
                                  ? "点击取消自增"
                                  : "点击设为可空"
                            }
                            onClick={() =>
                              handleBadge(
                                row,
                                badge === "UQ" ? "unique" : badge === "AUTO" ? "autoIncrement" : "nullable"
                              )
                            }
                          >
                            {badge}
                          </button>
                        ))}
                      <span
                        className="entity-cell entity-cell-default"
                        title={column.defaultValue ?? ""}
                        onDoubleClick={(event) => {
                          event.stopPropagation();
                          beginCell(row, "default");
                        }}
                      >
                        {edit?.row === row && edit.field === "default" ? (
                          <input
                            className="entity-input nodrag nopan nowheel"
                            autoFocus
                            value={edit.value}
                            onChange={(event) => setEdit({ ...edit, value: event.target.value })}
                            onPointerDown={(event) => event.stopPropagation()}
                            onKeyDown={(event) => {
                              event.stopPropagation();
                              if (event.key === "Enter") {
                                event.preventDefault();
                                advance(edit, "enter");
                              }
                              if (event.key === "Tab") {
                                event.preventDefault();
                                advance(edit, "tab");
                              }
                              if (event.key === "Escape") {
                                event.preventDefault();
                                cancelEditRef.current = true;
                                setEdit(null);
                              }
                            }}
                            onBlur={() => blurEdit(edit)}
                          />
                        ) : (
                          column.defaultValue != null && <span className="entity-default">= {column.defaultValue}</span>
                        )}
                      </span>
                    </span>
                  </>
                ) : null}
              </div>
            );
          })
        )}
        {!data.overview ? (
          <button type="button" className="entity-add nodrag" onClick={addField}>
            + 添加字段
          </button>
        ) : null}
      </div>

      <div className="entity-footer" style={{ height: 24 }}>
        {physical && footerBadges.length > 0 ? (
          footerBadges.map((badge) => (
            <span key={badge} className="entity-footer-badge">
              {badge}
            </span>
          ))
        ) : physical ? (
          <span className="entity-footer-empty">无附加选项</span>
        ) : null}
      </div>

      {menu ? (
        <div
          className="entity-menu"
          style={{ left: Math.max(0, menu.x - (cardRef.current?.getBoundingClientRect().left ?? 0)), top: Math.max(0, menu.y - (cardRef.current?.getBoundingClientRect().top ?? 0)) }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {menu.row === null ? (
            <>
              <button type="button" onClick={() => runMenu("copy-table")}>复制表名</button>
              <button type="button" onClick={() => runMenu("copy-key")}>复制自然键</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => runMenu("pk")}>
                {columns[menu.row]?.pk ? "取消主键" : "设为主键"}
              </button>
              <button type="button" onClick={() => runMenu("unique")}>
                {columns[menu.row]?.unique ? "取消唯一" : "设为唯一"}
              </button>
              <button type="button" onClick={() => runMenu("nullable")}>
                {columns[menu.row]?.nullable === false ? "设为可空" : "设为非空"}
              </button>
              <button type="button" onClick={() => runMenu("auto")}>
                {columns[menu.row]?.autoIncrement ? "取消自增" : "设为自增"}
              </button>
              <div className="entity-menu-sep" />
              <button type="button" onClick={() => runMenu("up")}>上移</button>
              <button type="button" onClick={() => runMenu("down")}>下移</button>
              <button type="button" onClick={() => runMenu("copy-column")}>复制字段</button>
              <button type="button" onClick={() => runMenu("copy-name")}>复制字段名</button>
              <div className="entity-menu-sep" />
              <button type="button" className="danger" onClick={() => runMenu("delete")}>删除字段</button>
            </>
          )}
        </div>
      ) : null}

      {selected || hovered
        ? SIDES.map((side) => (
            <span
              key={side}
              className={`dnode-anchor dnode-anchor-${side}`}
              title="拖动建立连线"
              onPointerDown={(event) => data.onStartConnect(id, side, event)}
            />
          ))
        : null}

      <NodeResizer
        isVisible={Boolean(selected) && !edit && tableEdit === null}
        minWidth={ENTITY_MIN_WIDTH}
        maxWidth={ENTITY_MAX_WIDTH}
        minHeight={size.h}
        maxHeight={size.h}
        lineStyle={{ borderColor: "transparent" }}
        handleStyle={{
          width: 8,
          height: 8,
          borderRadius: 2,
          background: "var(--entity-bg)",
          border: "1.5px solid var(--sel)"
        }}
        onResizeEnd={(_event, params) => data.onResize(id, params.width, size.h)}
      />
    </div>
  );
}

export const EntityNode = memo(EntityNodeInner);
