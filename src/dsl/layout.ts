import type { CoordExpr, DslProgram, GeometricIssue, Rect, ShapeNode, TextNode } from './types';

function estimateTextRect(label: string): { w: number; h: number } {
  const lines = label.split('\n');
  const maxChars = Math.max(...lines.map((l) => l.replace(/\$[^$]*\$/g, 'MATH').length), 1);
  return { w: Math.ceil(maxChars * 7.5 + 16), h: Math.ceil(lines.length * 18 + 12) };
}

function evalCoord(
  expr: CoordExpr,
  boxes: Map<string, Rect>,
  line: number,
  nodeId: string,
  issues: GeometricIssue[]
): number {
  if (expr.kind === 'abs') return expr.value;
  const ref = boxes.get(expr.refId);
  if (!ref) {
    issues.push({
      code: 'DANGLING_REF',
      line,
      nodeIds: [nodeId, expr.refId],
      message: `Node "${nodeId}" references unresolved anchor "@${expr.refId}.${expr.prop}"`,
    });
    return 0;
  }
  const baseMap = {
    l: ref.x,
    x: ref.x,
    r: ref.x + ref.w,
    cx: ref.x + ref.w / 2,
    t: ref.y,
    y: ref.y,
    b: ref.y + ref.h,
    cy: ref.y + ref.h / 2,
  };
  return baseMap[expr.prop] + expr.offset;
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function resolveAndVerify(program: DslProgram): {
  boxes: Map<string, Rect>;
  issues: GeometricIssue[];
} {
  const boxes = new Map<string, Rect>();
  const issues: GeometricIssue[] = [];
  const solidShapes: Array<{ node: ShapeNode | TextNode; rect: Rect }> = [];
  const { width: canvasW, height: canvasH } = program.scene;

  for (const node of program.nodes) {
    if (node.op === 'S' || node.op === '#') continue;

    if (node.op === 'E') {
      if (!boxes.has(node.fromId) || !boxes.has(node.toId)) {
        issues.push({
          code: 'DANGLING_REF',
          line: node.line,
          nodeIds: [node.id, node.fromId, node.toId],
          message: `Edge "${node.id}" connects to undefined node (${node.fromId} -> ${node.toId})`,
        });
      }
      continue;
    }

    const x = evalCoord(node.x, boxes, node.line, node.id, issues);
    const y = evalCoord(node.y, boxes, node.line, node.id, issues);
    const dims = node.op === 'T' ? estimateTextRect(node.label) : { w: node.w, h: node.h };
    const rect: Rect = { x, y, w: dims.w, h: dims.h };
    boxes.set(node.id, rect);

    if (x < 0 || y < 0 || x + rect.w > canvasW || y + rect.h > canvasH) {
      issues.push({
        code: 'OUT_OF_BOUNDS',
        line: node.line,
        nodeIds: [node.id],
        message: `Node "${node.id}" (${x},${y} ${rect.w}x${rect.h}) exceeds canvas ${canvasW}x${canvasH}`,
      });
    }

    if (node.op !== 'T' && node.op !== 'G') {
      const est = estimateTextRect(node.label);
      if (est.w > rect.w + 8 || est.h > rect.h + 6) {
        issues.push({
          code: 'TEXT_OVERFLOW',
          line: node.line,
          nodeIds: [node.id],
          message: `Label in "${node.id}" (~${est.w}x${est.h}) overflows box (${rect.w}x${rect.h})`,
        });
      }
    }

    if (node.op !== 'G') {
      solidShapes.push({ node, rect });
    }
  }

  for (let i = 0; i < solidShapes.length; i++) {
    for (let j = i + 1; j < solidShapes.length; j++) {
      const a = solidShapes[i];
      const b = solidShapes[j];
      if (rectsOverlap(a.rect, b.rect)) {
        issues.push({
          code: 'OVERLAP',
          line: b.node.line,
          nodeIds: [a.node.id, b.node.id],
          message: `AABB collision between "${a.node.id}" and "${b.node.id}"`,
        });
      }
    }
  }

  return { boxes, issues };
}