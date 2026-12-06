export type ShapeOp = 'G' | 'B' | 'P' | 'C' | 'O' | 'D';
export type EdgeStyle = 'solid' | 'dash' | 'dot' | 'ortho' | 'curve';
export type AnchorSide = 't' | 'r' | 'b' | 'l' | 'c';
export type CoordProp = 'l' | 'r' | 't' | 'b' | 'x' | 'y' | 'cx' | 'cy';

export type CoordExpr =
  | { kind: 'abs'; value: number }
  | { kind: 'rel'; refId: string; prop: CoordProp; offset: number };

export interface SceneNode {
  op: 'S';
  line: number;
  theme: string;
  width: number;
  height: number;
}

export interface ShapeNode {
  op: ShapeOp;
  line: number;
  id: string;
  x: CoordExpr;
  y: CoordExpr;
  w: number;
  h: number;
  color: string;
  label: string;
  props: Record<string, string>;
}

export interface TextNode {
  op: 'T';
  line: number;
  id: string;
  x: CoordExpr;
  y: CoordExpr;
  color: string;
  label: string;
  props: Record<string, string>;
}

export interface EdgeNode {
  op: 'E';
  line: number;
  id: string;
  fromId: string;
  fromSide: AnchorSide;
  toId: string;
  toSide: AnchorSide;
  style: EdgeStyle;
  label: string;
  props: Record<string, string>;
}

export interface CommentNode {
  op: '#';
  line: number;
  text: string;
}

export type DslNode = SceneNode | ShapeNode | TextNode | EdgeNode | CommentNode;

export interface DslProgram {
  scene: SceneNode;
  nodes: DslNode[]; // Preserves exact line order for lossless round-trip
}

export interface ParseError {
  line: number;
  message: string;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GeometricIssue {
  code: 'OVERLAP' | 'OUT_OF_BOUNDS' | 'TEXT_OVERFLOW' | 'DANGLING_REF' | 'CYCLE';
  line: number;
  nodeIds: string[];
  message: string;
}