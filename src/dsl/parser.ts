import type {
  AnchorSide,
  CoordExpr,
  CoordProp,
  DslNode,
  DslProgram,
  EdgeStyle,
  ParseError,
  SceneNode,
  ShapeOp,
} from './types';

const SHAPE_OPS = new Set<string>(['G', 'B', 'P', 'C', 'O', 'D']);
const EDGE_STYLES = new Set<string>(['solid', 'dash', 'dot', 'ortho', 'curve']);
const ANCHOR_SIDES = new Set<string>(['t', 'r', 'b', 'l', 'c']);
const COORD_PROPS = new Set<string>(['l', 'r', 't', 'b', 'x', 'y', 'cx', 'cy']);

function tokenizeLine(raw: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < raw.length) {
    while (i < raw.length && /\s/.test(raw[i])) i++;
    if (i >= raw.length) break;

    if (raw[i] === '"') {
      let buf = '"';
      i++;
      while (i < raw.length) {
        if (raw[i] === '\\' && i + 1 < raw.length) {
          buf += raw[i] + raw[i + 1];
          i += 2;
        } else if (raw[i] === '"') {
          buf += '"';
          i++;
          break;
        } else {
          buf += raw[i++];
        }
      }
      tokens.push(buf);
    } else {
      let start = i;
      while (i < raw.length && !/\s/.test(raw[i])) i++;
      tokens.push(raw.slice(start, i));
    }
  }
  return tokens;
}

function unquote(tok: string): string {
  if (!tok.startsWith('"') || !tok.endsWith('"')) return tok;
  return tok
    .slice(1, -1)
    .replace(/\\n/g, '\n')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function quote(str: string): string {
  const escaped = str
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n');
  return `"${escaped}"`;
}

function parseCoord(raw: string, line: number): CoordExpr {
  if (raw.startsWith('@')) {
    const m = raw.match(/^@([A-Za-z0-9_]+)\.([a-z]+)([+-]\d+(?:\.\d+)?)?$/);
    if (!m || !COORD_PROPS.has(m[2])) {
      throw new Error(`L${line}: Invalid relative coord "${raw}"`);
    }
    return {
      kind: 'rel',
      refId: m[1],
      prop: m[2] as CoordProp,
      offset: m[3] ? Number(m[3]) : 0,
    };
  }
  const num = Number(raw);
  if (Number.isNaN(num)) {
    throw new Error(`L${line}: Invalid numeric coord "${raw}"`);
  }
  return { kind: 'abs', value: num };
}

function parsePos(tok: string, line: number): [CoordExpr, CoordExpr] {
  const parts = tok.split(',');
  if (parts.length !== 2) throw new Error(`L${line}: Expected x,y position, got "${tok}"`);
  return [parseCoord(parts[0], line), parseCoord(parts[1], line)];
}

function parseSize(tok: string, line: number): [number, number] {
  const parts = tok.split(',');
  if (parts.length !== 2) throw new Error(`L${line}: Expected w,h size, got "${tok}"`);
  const w = Number(parts[0]);
  const h = Number(parts[1]);
  if (Number.isNaN(w) || Number.isNaN(h) || w <= 0 || h <= 0) {
    throw new Error(`L${line}: Invalid size "${tok}"`);
  }
  return [w, h];
}

function parseKv(tokens: string[]): Record<string, string> {
  const props: Record<string, string> = {};
  for (const t of tokens) {
    const idx = t.indexOf('=');
    if (idx > 0) {
      props[t.slice(0, idx)] = unquote(t.slice(idx + 1));
    }
  }
  return props;
}

export function parseSdDsl(source: string): { program: DslProgram; errors: ParseError[] } {
  const errors: ParseError[] = [];
  const nodes: DslNode[] = [];
  let scene: SceneNode = { op: 'S', line: 0, theme: 'IEEE_CLEAN', width: 800, height: 400 };
  const lines = source.replace(/\r\n/g, '\n').split('\n');

  lines.forEach((rawLine, idx) => {
    const lineNum = idx + 1;
    const trimmed = rawLine.trim();
    if (!trimmed) return;

    if (trimmed.startsWith('#')) {
      nodes.push({ op: '#', line: lineNum, text: trimmed });
      return;
    }

    const tok = tokenizeLine(trimmed);
    const op = tok[0];

    try {
      if (op === 'S') {
        if (tok.length < 4) throw new Error(`L${lineNum}: Scene requires S <theme> <w> <h>`);
        scene = {
          op: 'S',
          line: lineNum,
          theme: tok[1],
          width: Number(tok[2]),
          height: Number(tok[3]),
        };
        nodes.push(scene);
      } else if (SHAPE_OPS.has(op)) {
        if (tok.length < 6) {
          throw new Error(`L${lineNum}: ${op} requires <id> <x,y> <w,h> <color> "<label>"`);
        }
        const [x, y] = parsePos(tok[2], lineNum);
        const [w, h] = parseSize(tok[3], lineNum);
        nodes.push({
          op: op as ShapeOp,
          line: lineNum,
          id: tok[1],
          x,
          y,
          w,
          h,
          color: tok[4],
          label: unquote(tok[5]),
          props: parseKv(tok.slice(6)),
        });
      } else if (op === 'T') {
        if (tok.length < 5) {
          throw new Error(`L${lineNum}: T requires <id> <x,y> <color> "<label>"`);
        }
        const [x, y] = parsePos(tok[2], lineNum);
        nodes.push({
          op: 'T',
          line: lineNum,
          id: tok[1],
          x,
          y,
          color: tok[3],
          label: unquote(tok[4]),
          props: parseKv(tok.slice(5)),
        });
      } else if (op === 'E') {
        if (tok.length < 4) {
          throw new Error(`L${lineNum}: E requires <id> <src.side->dst.side> <style> ["label"]`);
        }
        const edgeMatch = tok[2].match(/^([A-Za-z0-9_]+)\.([trblc])->([A-Za-z0-9_]+)\.([trblc])$/);
        if (!edgeMatch || !ANCHOR_SIDES.has(edgeMatch[2]) || !ANCHOR_SIDES.has(edgeMatch[4])) {
          throw new Error(`L${lineNum}: Invalid edge endpoints "${tok[2]}"`);
        }
        if (!EDGE_STYLES.has(tok[3])) {
          throw new Error(`L${lineNum}: Invalid edge style "${tok[3]}"`);
        }
        const hasLabel = tok[4] && tok[4].startsWith('"');
        nodes.push({
          op: 'E',
          line: lineNum,
          id: tok[1],
          fromId: edgeMatch[1],
          fromSide: edgeMatch[2] as AnchorSide,
          toId: edgeMatch[3],
          toSide: edgeMatch[4] as AnchorSide,
          style: tok[3] as EdgeStyle,
          label: hasLabel ? unquote(tok[4]) : '',
          props: parseKv(tok.slice(hasLabel ? 5 : 4)),
        });
      } else {
        throw new Error(`L${lineNum}: Unknown opcode "${op}"`);
      }
    } catch (err) {
      errors.push({ line: lineNum, message: err instanceof Error ? err.message : String(err) });
    }
  });

  return { program: { scene, nodes }, errors };
}

function serializeCoord(c: CoordExpr): string {
  if (c.kind === 'abs') return String(Math.round(c.value * 100) / 100);
  if (c.offset === 0) return `@${c.refId}.${c.prop}`;
  const sign = c.offset > 0 ? '+' : '';
  return `@${c.refId}.${c.prop}${sign}${c.offset}`;
}

function serializeKv(props: Record<string, string>): string {
  const entries = Object.entries(props);
  if (!entries.length) return '';
  return ' ' + entries.map(([k, v]) => `${k}=${/\s/.test(v) ? quote(v) : v}`).join(' ');
}

export function serializeSdDsl(program: DslProgram): string {
  return program.nodes
    .map((n) => {
      if (n.op === '#') return n.text;
      if (n.op === 'S') return `S ${n.theme} ${n.width} ${n.height}`;
      if (n.op === 'T') {
        return `T ${n.id} ${serializeCoord(n.x)},${serializeCoord(n.y)} ${n.color} ${quote(n.label)}${serializeKv(n.props)}`;
      }
      if (n.op === 'E') {
        const lbl = n.label ? ` ${quote(n.label)}` : '';
        return `E ${n.id} ${n.fromId}.${n.fromSide}->${n.toId}.${n.toSide} ${n.style}${lbl}${serializeKv(n.props)}`;
      }
      return `${n.op} ${n.id} ${serializeCoord(n.x)},${serializeCoord(n.y)} ${n.w},${n.h} ${n.color} ${quote(n.label)}${serializeKv(n.props)}`;
    })
    .join('\n');
}