import { describe, expect, it } from 'vitest';
import { parseSdDsl } from '../../dsl/parser';
import { resolveAndVerify } from '../../dsl/layout';
import { addSymbolNode, deleteNodeById, updateNodeGeometry } from '../mutations';
import { exportProgramToSvg } from '../geometry';

const BASE = [
  'S IEEE_CLEAN 600 300',
  'B n1 40,100 120,60 c1 "Input"',
  'P n2 @n1.r+40,@n1.y 100,60 c2 "Conv"',
  'E e1 n1.r->n2.l solid "x2"',
].join('\n');

describe('Phase 2 Diagram Studio Logic', () => {
  it('syncs drag/resize mutations back to SD-DSL and keeps relative dependents valid', () => {
    const { program } = parseSdDsl(BASE);
    const updated = updateNodeGeometry(program, 'n1', 80, 120, 140, 70);
    const { program: p2, errors } = parseSdDsl(updated);
    expect(errors).toEqual([]);
    const { boxes, issues } = resolveAndVerify(p2);
    expect(boxes.get('n1')).toEqual({ x: 80, y: 120, w: 140, h: 70 });
    expect(boxes.get('n2')).toEqual({ x: 260, y: 120, w: 100, h: 60 });
    expect(issues).toEqual([]);
  });

  it('adds and deletes nodes cleanly including dangling edges', () => {
    const { program } = parseSdDsl(BASE);
    const withCyl = addSymbolNode(program, 'C');
    expect(withCyl).toContain('C c1 ');
    const deleted = deleteNodeById(program, 'n1');
    expect(deleted).not.toContain('B n1');
    expect(deleted).not.toContain('E e1');
  });

  it('exports valid standalone SVG with all shapes and markers', () => {
    const { program } = parseSdDsl(BASE);
    const { boxes } = resolveAndVerify(program);
    const svg = exportProgramToSvg(program, boxes);
    expect(svg.startsWith('<svg ')).toBe(true);
    expect(svg).toContain('marker-end="url(#arrow)"');
    expect(svg).toContain('Input');
    expect(svg.endsWith('</svg>')).toBe(true);
  });
});