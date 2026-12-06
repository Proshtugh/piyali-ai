import type { AnchorSide, DslProgram, EdgeStyle, Rect } from '../dsl/types';
import { getTheme, resolveColor } from './palettes';

export interface Point {
  x: number;
  y: number;
}

export function getAnchorPoint(rect: Rect, side: AnchorSide): Point {
  switch (side) {
    case 't':
      return { x: rect.x + rect.w / 2, y: rect.y };
    case 'r':
      return { x: rect.x + rect.w, y: rect.y + rect.h / 2 };
    case 'b':
      return { x: rect.x + rect.w / 2, y: rect.y + rect.h };
    case 'l':
      return { x: rect.x, y: rect.y + rect.h / 2 };
    case 'c':
      return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  }
}

export function computeEdgePoints(
  from: Point,
  fromSide: AnchorSide,
  to: Point,
  toSide: AnchorSide,
  style: EdgeStyle
): number[] {
  if (style === 'ortho') {
    const horiz = fromSide === 'l' || fromSide === 'r';
    if (horiz && (toSide === 'l' || toSide === 'r')) {
      const midX = (from.x + to.x) / 2;
      return [from.x, from.y, midX, from.y, midX, to.y, to.x, to.y];
    }
    if (!horiz && (toSide === 't' || toSide === 'b')) {
      const midY = (from.y + to.y) / 2;
      return [from.x, from.y, from.x, midY, to.x, midY, to.x, to.y];
    }
    return horiz
      ? [from.x, from.y, to.x, from.y, to.x, to.y]
      : [from.x, from.y, from.x, to.y, to.x, to.y];
  }

  if (style === 'curve') {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const midX = (from.x + to.x) / 2 - dy * 0.15;
    const midY = (from.y + to.y) / 2 + dx * 0.15;
    return [from.x, from.y, midX, midY, to.x, to.y];
  }

  return [from.x, from.y, to.x, to.y];
}

export function getMidpoint(pts: number[]): Point {
  const count = pts.length / 2;
  if (count <= 2) {
    return { x: (pts[0] + pts[2]) / 2, y: (pts[1] + pts[3]) / 2 };
  }
  const midIdx = Math.floor(count / 2) * 2;
  return {
    x: (pts[midIdx - 2] + pts[midIdx]) / 2,
    y: (pts[midIdx - 1] + pts[midIdx + 1]) / 2,
  };
}

export function formatMathDisplay(raw: string): string {
  return raw
    .replace(/\$/g, '')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .replace(/\\pm/g, '±')
    .replace(/\\le/g, '≤')
    .replace(/\\ge/g, '≥')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\gamma/g, 'γ')
    .replace(/\\lambda/g, 'λ')
    .replace(/\\sigma/g, 'σ')
    .replace(/\\mu/g, 'μ')
    .replace(/\\rightarrow/g, '→');
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function svgMultilineText(
  text: string,
  cx: number,
  cy: number,
  color: string,
  fontSize = 13,
  bold = false
): string {
  const lines = formatMathDisplay(text).split('\n');
  const lineH = fontSize * 1.3;
  const startY = cy - ((lines.length - 1) * lineH) / 2;
  const weight = bold ? '600' : '400';
  const tspans = lines
    .map(
      (line, i) =>
        `<tspan x="${cx}" y="${(startY + i * lineH).toFixed(1)}">${escapeXml(line)}</tspan>`
    )
    .join('');
  return `<text text-anchor="middle" dominant-baseline="central" fill="${color}" font-family="Inter, Arial, sans-serif" font-size="${fontSize}" font-weight="${weight}">${tspans}</text>`;
}

export function exportProgramToSvg(program: DslProgram, boxes: Map<string, Rect>): string {
  const { width, height, theme: themeName } = program.scene;
  const theme = getTheme(themeName);
  const elements: string[] = [];

  for (const node of program.nodes) {
    if (node.op === 'S' || node.op === '#') continue;

    if (node.op === 'E') {
      const a = boxes.get(node.fromId);
      const b = boxes.get(node.toId);
      if (!a || !b) continue;
      const pts = computeEdgePoints(
        getAnchorPoint(a, node.fromSide),
        node.fromSide,
        getAnchorPoint(b, node.toSide),
        node.toSide,
        node.style
      );
      const dash =
        node.style === 'dash'
          ? ' stroke-dasharray="6,4"'
          : node.style === 'dot'
            ? ' stroke-dasharray="2,4"'
            : '';

      if (node.style === 'curve' && pts.length === 6) {
        elements.push(
          `<path d="M ${pts[0]} ${pts[1]} Q ${pts[2]} ${pts[3]} ${pts[4]} ${pts[5]}" fill="none" stroke="${theme.edge}" stroke-width="1.8"${dash} marker-end="url(#arrow)" />`
        );
      } else {
        const pairs: string[] = [];
        for (let i = 0; i < pts.length; i += 2) pairs.push(`${pts[i]},${pts[i + 1]}`);
        elements.push(
          `<polyline points="${pairs.join(' ')}" fill="none" stroke="${theme.edge}" stroke-width="1.8"${dash} marker-end="url(#arrow)" />`
        );
      }
      if (node.label) {
        const mid = getMidpoint(pts);
        elements.push(svgMultilineText(node.label, mid.x, mid.y - 10, theme.edge, 11));
      }
      continue;
    }

    const r = boxes.get(node.id);
    if (!r) continue;
    const c = resolveColor(themeName, node.color);

    if (node.op === 'G') {
      elements.push(
        `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="8" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.5" stroke-dasharray="5,4" />`,
        `<text x="${r.x + 12}" y="${r.y + 18}" fill="${c.text}" font-family="Inter, Arial, sans-serif" font-size="12" font-weight="600">${escapeXml(formatMathDisplay(node.label))}</text>`
      );
    } else if (node.op === 'B') {
      elements.push(
        `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="6" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.8" />`,
        svgMultilineText(node.label, r.x + r.w / 2, r.y + r.h / 2, c.text, 13, true)
      );
    } else if (node.op === 'P') {
      const d = Math.min(14, r.w * 0.18, r.h * 0.25);
      elements.push(
        `<polygon points="${r.x},${r.y} ${r.x + d},${r.y - d} ${r.x + r.w + d},${r.y - d} ${r.x + r.w},${r.y}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.5" opacity="0.88" />`,
        `<polygon points="${r.x + r.w},${r.y} ${r.x + r.w + d},${r.y - d} ${r.x + r.w + d},${r.y + r.h - d} ${r.x + r.w},${r.y + r.h}" fill="${c.stroke}" stroke="${c.stroke}" stroke-width="1.5" opacity="0.35" />`,
        `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.8" />`,
        svgMultilineText(node.label, r.x + r.w / 2, r.y + r.h / 2, c.text, 13, true)
      );
    } else if (node.op === 'C') {
      const ry = Math.min(10, r.h * 0.2);
      elements.push(
        `<path d="M ${r.x} ${r.y + ry} L ${r.x} ${r.y + r.h - ry} A ${r.w / 2} ${ry} 0 0 0 ${r.x + r.w} ${r.y + r.h - ry} L ${r.x + r.w} ${r.y + ry} Z" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.8" />`,
        `<ellipse cx="${r.x + r.w / 2}" cy="${r.y + ry}" rx="${r.w / 2}" ry="${ry}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.8" />`,
        svgMultilineText(node.label, r.x + r.w / 2, r.y + r.h / 2 + ry * 0.4, c.text, 13, true)
      );
    } else if (node.op === 'O') {
      elements.push(
        `<ellipse cx="${r.x + r.w / 2}" cy="${r.y + r.h / 2}" rx="${r.w / 2}" ry="${r.h / 2}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.8" />`,
        svgMultilineText(node.label, r.x + r.w / 2, r.y + r.h / 2, c.text, 13, true)
      );
    } else if (node.op === 'D') {
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      elements.push(
        `<polygon points="${cx},${r.y} ${r.x + r.w},${cy} ${cx},${r.y + r.h} ${r.x},${cy}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.8" />`,
        svgMultilineText(node.label, cx, cy, c.text, 12, true)
      );
    } else if (node.op === 'T') {
      elements.push(svgMultilineText(node.label, r.x + r.w / 2, r.y + r.h / 2, c.text, 13, false));
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `  <defs>`,
    `    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">`,
    `      <path d="M 0 1 L 10 5 L 0 9 z" fill="${theme.edge}" />`,
    `    </marker>`,
    `  </defs>`,
    `  <rect width="100%" height="100%" fill="${theme.bg}" />`,
    ...elements.map((el) => `  ${el}`),
    `</svg>`,
  ].join('\n');
}