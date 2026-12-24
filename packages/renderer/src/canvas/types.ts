import type { Node } from "@xyflow/react";
import type {
  CommitOptions,
  DiagramNode,
  DocRecipe,
  PortSide,
  SchemeColors
} from "@drawit/core";
import type { PointerEvent as ReactPointerEvent } from "react";

export interface DNodeData extends Record<string, unknown> {
  node: DiagramNode;
  width: number;
  height: number;
  editing: boolean;
  colors: SchemeColors;
  onCommit: (recipe: DocRecipe, options?: CommitOptions) => void;
  onStartConnect: (nodeId: string, side: PortSide, event: ReactPointerEvent) => void;
  onEditingDone: () => void;
  onResize: (nodeId: string, width: number, height: number) => void;
}

export type FlowNode = Node<DNodeData, "dnode">;

export interface Selection {
  nodes: string[];
  edges: string[];
}
