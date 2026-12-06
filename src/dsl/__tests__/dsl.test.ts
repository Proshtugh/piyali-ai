import { describe, expect, it } from 'vitest';
import { parseSdDsl, serializeSdDsl } from '../parser';
import { resolveAndVerify } from '../layout';

const SAMPLE_DSL = [
  'S IEEE_CLEAN 800 400',
  'G g1 20,20 760,360 g0 "Encoder-Decoder Pipeline"',
  'B n1 60,150 140,60 c1 "Input\\n$512 \\\\times 512$"',
  'P n2 @n1.r+50,@n1.y 110,70 c2 "Conv Block\\n3x3"',
  'B n3 @n2.r+50,@n1.y 130,60 c3 "Latent\\nBottleneck"',
  'E e1 n1.r->n2.l solid "stride 2"',
  'E e2 n2.r->n3.l ortho "INT8"',
].join('\n');

describe('SD-DSL Phase 1 Engine', () => {
  it('achieves 100% lossless round-trip parse -> serialize', () => {
    const { program, errors } = parseSdDsl(SAMPLE_DSL);
    expect(errors).toEqual([]);
    expect(serializeSdDsl(program)).toBe(SAMPLE_DSL);
  });

  it('resolves relative anchors and verifies zero geometric issues', () => {
    const { program } = parseSdDsl(SAMPLE_DSL);
    const { boxes, issues } = resolveAndVerify(program);
    expect(boxes.get('n2')).toEqual({ x: 250, y: 150, w: 110, h: 70 });
    expect(boxes.get('n3')).toEqual({ x: 410, y: 150, w: 130, h: 60 });
    expect(issues).toEqual([]);
  });

  it('detects AABB overlap and out-of-bounds violations', () => {
    const broken = [
      'S IEEE_CLEAN 300 200',
      'B a 20,20 120,60 c1 "Block A"',
      'B b 80,40 120,60 c2 "Block B"',
      'B c 250,20 120,60 c3 "Clipped"',
    ].join('\n');
    const { program } = parseSdDsl(broken);
    const { issues } = resolveAndVerify(program);
    expect(issues.some((i) => i.code === 'OVERLAP')).toBe(true);
    expect(issues.some((i) => i.code === 'OUT_OF_BOUNDS')).toBe(true);
  });
});