import type { DslNode, DslProgram, ShapeOp } from '../dsl/types';
import { serializeSdDsl } from '../dsl/parser';

export function snap(val: number, gridSize: number): number {
  if (gridSize <= 1) return Math.round(val);
  return Math.round(val / gridSize) * gridSize;
}

export function updateNodeGeometry(
  program: DslProgram,
  id: string,
  x: number,
  y: number,
  w?: number,
  h?: number
): string {
  const nodes: DslNode[] = program.nodes.map((n) => {
    if (n.op === 'S' || n.op === '#' || n.op === 'E' || n.id !== id) return n;
    if (n.op === 'T') {
      return { ...n, x: { kind: 'abs', value: x }, y: { kind: 'abs', value: y } };
    }
    return {
      ...n,
      x: { kind: 'abs', value: x },
      y: { kind: 'abs', value: y },
      w: w !== undefined ? Math.max(24, Math.round(w)) : n.w,
      h: h !== undefined ? Math.max(24, Math.round(h)) : n.h,
    };
  });
  return serializeSdDsl({ ...program, nodes });
}

export function updateNodeFields(
  program: DslProgram,
  id: string,
  patch: { label?: string; color?: string; w?: number; h?: number }
): string {
  const nodes: DslNode[] = program.nodes.map((n) => {
    if (n.op === 'S' || n.op === '#' || n.id !== id) return n;
    if (n.op === 'E') {
      return patch.label !== undefined ? { ...n, label: patch.label } : n;
    }
    if (n.op === 'T') {
      return {
        ...n,
        label: patch.label ?? n.label,
        color: patch.color ?? n.color,
      };
    }
    return {
      ...n,
      label: patch.label ?? n.label,
      color: patch.color ?? n.color,
      w: patch.w !== undefined ? Math.max(24, patch.w) : n.w,
      h: patch.h !== undefined ? Math.max(24, patch.h) : n.h,
    };
  });
  return serializeSdDsl({ ...program, nodes });
}

export function updateSceneTheme(program: DslProgram, theme: string): string {
  let hasScene = false;
  const nodes: DslNode[] = program.nodes.map((n) => {
    if (n.op === 'S') {
      hasScene = true;
      return { ...n, theme };
    }
    return n;
  });
  const scene = { ...program.scene, theme };
  if (!hasScene) nodes.unshift(scene);
  return serializeSdDsl({ scene, nodes });
}

export function addSymbolNode(program: DslProgram, op: ShapeOp | 'T'): string {
  const existingIds = new Set(
    program.nodes.filter((n): n is Exclude<DslNode, { op: 'S' | '#' }> => n.op !== 'S' && n.op !== '#').map((n) => n.id)
  );
  const prefix = op.toLowerCase();
  let idx = 1;
  while (existingIds.has(`${prefix}${idx}`)) idx++;
  const id = `${prefix}${idx}`;

  const offset = ((idx - 1) % 6) * 20;
  const baseX = 80 + offset;
  const baseY = 80 + offset;

  const newNode: DslNode =
    op === 'T'
      ? {
          op: 'T',
          line: program.nodes.length + 1,
          id,
          x: { kind: 'abs', value: baseX },
          y: { kind: 'abs', value: baseY },
          color: 'g3',
          label: 'Annotation',
          props: {},
        }
      : {
          op,
          line: program.nodes.length + 1,
          id,
          x: { kind: 'abs', value: baseX },
          y: { kind: 'abs', value: baseY },
          w: op === 'G' ? 280 : op === 'O' ? 80 : 120,
          h: op === 'G' ? 160 : op === 'O' ? 80 : 60,
          color: op === 'G' ? 'g0' : 'c1',
          label: op === 'G' ? 'Sub-Module' : `Layer ${id.toUpperCase()}`,
          props: {},
        };

  return serializeSdDsl({ ...program, nodes: [...program.nodes, newNode] });
}

export function deleteNodeById(program: DslProgram, id: string): string {
  const nodes = program.nodes.filter((n) => {
    if (n.op === 'S' || n.op === '#') return true;
    if (n.id === id) return false;
    if (n.op === 'E' && (n.fromId === id || n.toId === id)) return false;
    return true;
  });
  return serializeSdDsl({ ...program, nodes });
}

export function moveLayer(program: DslProgram, id: string, direction: -1 | 1): string {
  const nodes = [...program.nodes];
  const idx = nodes.findIndex((n) => n.op !== 'S' && n.op !== '#' && n.id === id);
  if (idx === -1) return serializeSdDsl(program);
  const target = idx + direction;
  if (target < 0 || target >= nodes.length || nodes[target].op === 'S') {
    return serializeSdDsl(program);
  }
  [nodes[idx], nodes[target]] = [nodes[target], nodes[idx]];
  return serializeSdDsl({ ...program, nodes });
}