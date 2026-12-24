import type { Node } from "@xyflow/react";
import type {
  CommitOptions,
  DiagramNode,
  DocRecipe,
  EntityData,
  FkRef,
  PortSide,
  SchemeColors,
  ViewMode
} from "@drawit/core";
import type { PointerEvent as ReactPointerEvent } from "react";

export interface DNodeData extends Record<string, unknown> {
  node: DiagramNode;
  width: number;
  height: number;
  editing: boolean;
  colors: SchemeColors;
  viewMode: ViewMode;
  overview: boolean;
  dimmed: boolean;
  fkColumns: string[];
  onCommit: (recipe: DocRecipe, options?: CommitOptions) => void;
  onStartConnect: (nodeId: string, side: PortSide, event: ReactPointerEvent) => void;
  onEditingDone: () => void;
  onResize: (nodeId: string, width: number, height: number) => void;
  onRenameEntity: (nodeId: string, next: { schema?: string; table: string }) => boolean;
  onRenameColumn: (nodeId: string, index: number, name: string) => boolean;
  onNotice: (message: string, error?: boolean) => void;
}

export type FlowNode = Node<DNodeData, "dnode" | "entity">;

export interface Selection {
  nodes: string[];
  edges: string[];
}

export type EntityNodeData = EntityData;
export type { FkRef };
