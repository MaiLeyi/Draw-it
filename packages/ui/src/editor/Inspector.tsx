import {
  alignNodes,
  APPEARANCE_TEMPLATES,
  appearanceTokens,
  bringToFront,
  clampSize,
  groupNodes,
  isEntityNode,
  nodeSize,
  sendToBack,
  setEdgeLabelPlace,
  setEdgeWaypoints,
  setNodeShape,
  setNodeSize,
  setNodeText,
  setTemplate,
  SHAPE_LABELS,
  ungroup,
  updateEdge,
  type AlignMode,
  type CommitOptions,
  type DiagramDoc,
  type DiagramEdge,
  type DiagramNode,
  type DocRecipe,
  type ShapeType
} from "@drawit/core";
import type { Selection } from "@drawit/renderer";
import { IconGroup, IconTrash } from "../icons";
import { EntityInspector, FkMappingEditor } from "./EntityInspector";

interface InspectorProps {
  doc: DiagramDoc;
  selection: Selection;
  dark: boolean;
  onCommit: (recipe: DocRecipe, options?: CommitOptions) => void;
  onDeleteSelection: () => void;
  onDuplicateSelection: () => void;
  onNotice?: (message: string, error?: boolean) => void;
}

const ALIGN_ACTIONS: Array<{ mode: AlignMode; label: string }> = [
  { mode: "left", label: "左对齐" },
  { mode: "centerX", label: "水平居中" },
  { mode: "right", label: "右对齐" },
  { mode: "top", label: "顶对齐" },
  { mode: "centerY", label: "垂直居中" },
  { mode: "bottom", label: "底对齐" }
];

function TemplatePicker({
  templateId,
  dark,
  onChange
}: {
  templateId: string;
  dark: boolean;
  onChange: (id: string) => void;
}): JSX.Element {
  return (
    <div className="skin-row">
      {APPEARANCE_TEMPLATES.map((template) => {
        const tokens = appearanceTokens(template.id, dark);
        const colors = {
          bg: tokens["--canvas-bg"],
          fill: tokens["--node-bg"],
          line: tokens["--sel"]
        };
        return (
          <button
            key={template.id}
            type="button"
            className={`skin ${template.id === templateId ? "on" : ""}`}
            onClick={() => onChange(template.id)}
            title={template.desc}
          >
            <span
              className="skin-preview"
              style={
                {
                  "--sk-bg": colors.bg,
                  "--sk-fill": colors.fill,
                  "--sk-line": colors.line
                } as React.CSSProperties
              }
            />
            {template.name}
          </button>
        );
      })}
    </div>
  );
}

export function Inspector({
  doc,
  selection,
  dark,
  onCommit,
  onDeleteSelection,
  onDuplicateSelection,
  onNotice
}: InspectorProps): JSX.Element {
  const selectedNodes = doc.structure.nodes.filter((node) => selection.nodes.includes(node.id));
  const selectedEdge: DiagramEdge | undefined = selection.edges
    .map((id) => doc.structure.edges.find((edge) => edge.id === id))
    .find((edge): edge is DiagramEdge => Boolean(edge));

  const changeTemplate = (id: string) => onCommit((draft) => setTemplate(draft, id));

  const templateSection = (
    <>
      <div className="divider" />
      <div className="insp-head">
        整图主题 <span className="chip muted">一键切换</span>
      </div>
      <TemplatePicker templateId={doc.templateId} dark={dark} onChange={changeTemplate} />
      <div className="note">配色不写入文档。换模板只换渲染层样式变量，节点数据一行都不变。</div>
    </>
  );

  if (selectedEdge && selectedNodes.length === 0) {
    return (
      <aside className="inspector">
        <div className="insp-head">
          连线属性 <span className="chip">连线</span>
        </div>

        <div className="field">
          <div className="f-label">标签</div>
          <input
            className="input"
            value={selectedEdge.label ?? ""}
            placeholder="双击连线也可以编辑"
            onChange={(event) =>
              onCommit(
                (draft) =>
                  updateEdge(draft, selectedEdge.id, {
                    label: event.target.value || undefined
                  }),
                { mergeKey: `edge-label:${selectedEdge.id}` }
              )
            }
          />
        </div>

        <div className="field">
          <div className="f-label">标签位置</div>
          <div className="seg">
            {[
              { place: "middle" as const, label: "中间" },
              { place: "start" as const, label: "起点" },
              { place: "end" as const, label: "终点" }
            ].map((option) => {
              const current = selectedEdge.labelPlace ?? "middle";
              return (
                <button
                  key={option.place}
                  type="button"
                  className={current === option.place ? "on" : ""}
                  onClick={() =>
                    onCommit((draft) => setEdgeLabelPlace(draft, selectedEdge.id, option.place))
                  }
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="field">
          <div className="f-label">线型</div>
          <div className="seg">
            <button
              type="button"
              className={selectedEdge.dashed ? "" : "on"}
              onClick={() => onCommit((draft) => updateEdge(draft, selectedEdge.id, { dashed: false }))}
            >
              实线
            </button>
            <button
              type="button"
              className={selectedEdge.dashed ? "on" : ""}
              onClick={() => onCommit((draft) => updateEdge(draft, selectedEdge.id, { dashed: true }))}
            >
              虚线
            </button>
          </div>
        </div>

        <div className="field">
          <div className="f-label">箭头</div>
          <div className="seg">
            <button
              type="button"
              className={selectedEdge.arrow === false ? "" : "on"}
              onClick={() => onCommit((draft) => updateEdge(draft, selectedEdge.id, { arrow: true }))}
            >
              有箭头
            </button>
            <button
              type="button"
              className={selectedEdge.arrow === false ? "on" : ""}
              onClick={() => onCommit((draft) => updateEdge(draft, selectedEdge.id, { arrow: false }))}
            >
              无箭头
            </button>
          </div>
        </div>

        {selectedEdge.waypoints && selectedEdge.waypoints.length > 0 ? (
          <div className="field">
            <div className="f-label">手动折点 {selectedEdge.waypoints.length} 个</div>
            <button
              type="button"
              className="btn"
              style={{ width: "100%", justifyContent: "center" }}
              onClick={() => onCommit((draft) => setEdgeWaypoints(draft, selectedEdge.id, []))}
            >
              恢复自动路由
            </button>
          </div>
        ) : null}

        {selectedEdge.kind === "fk" ? (
          <>
            <div className="divider" />
            <div className="insp-head">外键关系</div>
            <FkMappingEditor
              doc={doc}
              edge={selectedEdge}
              onCommit={onCommit}
              onNotice={onNotice}
            />
          </>
        ) : null}

        <div className="divider" />
        <div className="action-list">
          <button type="button" className="danger" onClick={onDeleteSelection}>
            <IconTrash size={14} style={{ display: "inline", marginRight: 6, verticalAlign: -2 }} />
            删除连线
          </button>
        </div>
        {templateSection}
      </aside>
    );
  }

  if (selectedNodes.length === 1) {
    const node = selectedNodes[0];
    if (isEntityNode(node)) {
      return (
        <EntityInspector
          doc={doc}
          node={node}
          onCommit={onCommit}
          onNotice={onNotice ?? (() => undefined)}
        />
      );
    }
    const size = nodeSize(node);
    const updateNode = (recipe: (draft: DiagramDoc, target: DiagramNode) => void, mergeKey?: string) => {
      onCommit((draft) => {
        const target = draft.structure.nodes.find((item) => item.id === node.id);
        if (target) recipe(draft, target);
      }, mergeKey ? { mergeKey } : undefined);
    };

    return (
      <aside className="inspector">
        <div className="insp-head">
          节点属性
          <span className="chip">{SHAPE_LABELS[(node.type as ShapeType) ?? "rect"] ?? "矩形"}</span>
        </div>

        <div className="field">
          <div className="f-label">文本</div>
          <input
            className="input"
            value={node.text}
            onChange={(event) =>
              updateNode((draft) => setNodeText(draft, node.id, event.target.value), `inspector-text:${node.id}`)
            }
          />
        </div>

        <div className="field">
          <div className="f-label">形状</div>
          <div className="seg">
            {(["rect", "round", "decision"] as ShapeType[]).map((shape) => (
              <button
                key={shape}
                type="button"
                className={node.type === shape ? "on" : ""}
                onClick={() =>
                  updateNode((draft) => {
                    setNodeShape(draft, node.id, shape);
                  })
                }
              >
                {SHAPE_LABELS[shape]}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <div className="f-label">尺寸</div>
          <div className="row-2">
            <input
              className="input"
              type="number"
              min={60}
              max={600}
              value={Math.round(size.w)}
              onChange={(event) =>
                updateNode((draft) =>
                  setNodeSize(draft, node.id, {
                    w: Number(event.target.value) || size.w,
                    h: nodeSize(node).h
                  })
                )
              }
            />
            <input
              className="input"
              type="number"
              min={32}
              max={600}
              value={Math.round(size.h)}
              onChange={(event) =>
                updateNode((draft) => {
                  const next = clampSize(size.w, Number(event.target.value) || size.h);
                  setNodeSize(draft, node.id, next);
                })
              }
            />
          </div>
        </div>

        <div className="divider" />
        <div className="action-list">
          <button type="button" onClick={onDuplicateSelection}>
            再制（偏移 16px）
          </button>
          <button type="button" onClick={() => onCommit((draft) => bringToFront(draft, [node.id]))}>
            置于顶层
          </button>
          <button type="button" onClick={() => onCommit((draft) => sendToBack(draft, [node.id]))}>
            置于底层
          </button>
          <button type="button" className="danger" onClick={onDeleteSelection}>
            删除节点
          </button>
        </div>
        {templateSection}
      </aside>
    );
  }

  if (selectedNodes.length > 1) {
    const ids = selectedNodes.map((node) => node.id);
    return (
      <aside className="inspector">
        <div className="insp-head">
          多选 {selectedNodes.length} 个节点
          <span className="chip muted">对齐</span>
        </div>
        <div className="align-grid">
          {ALIGN_ACTIONS.map((action) => (
            <button
              key={action.mode}
              type="button"
              onClick={() => onCommit((draft) => alignNodes(draft, ids, action.mode))}
            >
              {action.label}
            </button>
          ))}
        </div>
        <div className="divider" />
        <div className="action-list">
          <button
            type="button"
            onClick={() => onCommit((draft) => groupNodes(draft, ids))}
          >
            <IconGroup size={14} style={{ display: "inline", marginRight: 6, verticalAlign: -2 }} />
            分组（Cmd+G）
          </button>
          <button
            type="button"
            onClick={() => {
              const groupIds = doc.structure.groups
                .filter((group) => group.members.some((member) => ids.includes(member)))
                .map((group) => group.id);
              if (groupIds.length > 0) onCommit((draft) => ungroup(draft, groupIds));
            }}
          >
            取消分组
          </button>
          <button type="button" onClick={onDuplicateSelection}>
            再制
          </button>
          <button type="button" className="danger" onClick={onDeleteSelection}>
            删除选中
          </button>
        </div>
        {templateSection}
      </aside>
    );
  }

  return (
    <aside className="inspector">
      <div className="insp-head">
        画布 <span className="chip muted">结构层</span>
      </div>
      {templateSection}
      <div className="divider" />
      <div className="insp-head">布局</div>
      <div className="meta-row">
        <span>节点</span>
        <span>{doc.structure.nodes.length}</span>
      </div>
      <div className="meta-row">
        <span>连线</span>
        <span>{doc.structure.edges.length}</span>
      </div>
      <div className="meta-row">
        <span>手动固定位置</span>
        <span>{doc.layout.pinned.length}</span>
      </div>
      <div className="meta-row">
        <span>自动布局</span>
        <span>{doc.layout.algorithm ?? "manual"}</span>
      </div>
      <div className="note">手动拖过的节点标记为 pinned，重新自动布局不会覆盖它们的位置。</div>
    </aside>
  );
}
