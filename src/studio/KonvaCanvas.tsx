import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import Konva from 'konva';
import type { DslProgram, Rect } from '../dsl/types';
import { getTheme, resolveColor } from './palettes';
import { computeEdgePoints, formatMathDisplay, getAnchorPoint, getMidpoint } from './geometry';
import { snap } from './mutations';

export interface KonvaCanvasHandle {
  exportPngDataUrl: (pixelRatio: number) => string | null;
}

interface KonvaCanvasProps {
  program: DslProgram;
  boxes: Map<string, Rect>;
  selectedId: string | null;
  gridSize: number;
  zoom: number;
  onSelect: (id: string | null) => void;
  onNodeMoveResize: (id: string, x: number, y: number, w?: number, h?: number) => void;
}

export const KonvaCanvas = forwardRef<KonvaCanvasHandle, KonvaCanvasProps>(
  function KonvaCanvas(
    { program, boxes, selectedId, gridSize, zoom, onSelect, onNodeMoveResize },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<Konva.Stage | null>(null);
    const trRef = useRef<Konva.Transformer | null>(null);

    useImperativeHandle(ref, () => ({
      exportPngDataUrl(pixelRatio: number) {
        const stage = stageRef.current;
        if (!stage) return null;
        const tr = trRef.current;
        const prevVisible = tr?.visible() ?? false;
        const prevScale = stage.scaleX();
        if (tr) tr.visible(false);
        stage.scale({ x: 1, y: 1 });
        stage.size({ width: program.scene.width, height: program.scene.height });
        stage.draw();
        const url = stage.toDataURL({ pixelRatio, mimeType: 'image/png' });
        stage.scale({ x: prevScale, y: prevScale });
        stage.size({
          width: program.scene.width * prevScale,
          height: program.scene.height * prevScale,
        });
        if (tr) tr.visible(prevVisible);
        stage.draw();
        return url;
      },
    }));

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const { width, height, theme: themeName } = program.scene;
      const theme = getTheme(themeName);

      if (stageRef.current) {
        stageRef.current.destroy();
      }

      const stage = new Konva.Stage({
        container,
        width: width * zoom,
        height: height * zoom,
        scaleX: zoom,
        scaleY: zoom,
      });
      stageRef.current = stage;

      const bgLayer = new Konva.Layer({ listening: true });
      const bgRect = new Konva.Rect({
        x: 0,
        y: 0,
        width,
        height,
        fill: theme.bg,
        stroke: theme.grid,
        strokeWidth: 1,
      });
      bgRect.on('click tap', () => onSelect(null));
      bgLayer.add(bgRect);

      if (gridSize >= 5) {
        for (let gx = gridSize; gx < width; gx += gridSize) {
          bgLayer.add(
            new Konva.Line({
              points: [gx, 0, gx, height],
              stroke: theme.grid,
              strokeWidth: 0.5,
              listening: false,
            })
          );
        }
        for (let gy = gridSize; gy < height; gy += gridSize) {
          bgLayer.add(
            new Konva.Line({
              points: [0, gy, width, gy],
              stroke: theme.grid,
              strokeWidth: 0.5,
              listening: false,
            })
          );
        }
      }
      stage.add(bgLayer);

      const contentLayer = new Konva.Layer();
      const shapeGroups = new Map<string, Konva.Group>();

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
            node.style === 'dash' ? [6, 4] : node.style === 'dot' ? [2, 4] : undefined;

          const arrow = new Konva.Arrow({
            points: pts,
            stroke: selectedId === node.id ? '#2563EB' : theme.edge,
            fill: selectedId === node.id ? '#2563EB' : theme.edge,
            strokeWidth: selectedId === node.id ? 2.5 : 1.8,
            pointerLength: 8,
            pointerWidth: 7,
            dash,
            tension: node.style === 'curve' ? 0.45 : 0,
            hitStrokeWidth: 12,
          });
          arrow.on('click tap', (e) => {
            e.cancelBubble = true;
            onSelect(node.id);
          });
          contentLayer.add(arrow);

          if (node.label) {
            const mid = getMidpoint(pts);
            const pillW = Math.max(46, node.label.length * 6.5 + 14);
            contentLayer.add(
                new Konva.Rect({
                x: mid.x - pillW / 2,
                y: mid.y - 10,
                width: pillW,
                height: 20,
                cornerRadius: 10,
                fill: theme.pillBg,
                stroke: theme.edge,
                strokeWidth: 0.8,
                listening: false,
                }),
                new Konva.Text({
                x: mid.x - pillW / 2,
                y: mid.y - 10,
                width: pillW,
                height: 20,
                text: formatMathDisplay(node.label),
                fontSize: 10.5,
                fontStyle: 'bold',
                fontFamily: 'Inter, Arial, sans-serif',
                fill: theme.edge,
                align: 'center',
                verticalAlign: 'middle',
                listening: false,
                })
            );
            }
          continue;
        }

        const r = boxes.get(node.id);
        if (!r) continue;
        const c = resolveColor(themeName, node.color);

        const group = new Konva.Group({
          id: node.id,
          x: r.x,
          y: r.y,
          width: r.w,
          height: r.h,
          draggable: true,
        });

        if (node.op === 'G') {
          group.add(
            new Konva.Rect({
              width: r.w,
              height: r.h,
              cornerRadius: 8,
              fillLinearGradientStartPoint: { x: 0, y: 0 },
                fillLinearGradientEndPoint: { x: 0, y: r.h },
                fillLinearGradientColorStops: [0, c.fillTop, 1, c.fillBottom],
                shadowColor: 'rgba(15, 23, 42, 0.22)',
                shadowBlur: 8,
                shadowOffsetY: 3,
              stroke: c.stroke,
              strokeWidth: 1.5,
              dash: [5, 4],
            }),
            new Konva.Text({
              x: 10,
              y: 8,
              width: r.w - 20,
              text: formatMathDisplay(node.label),
              fontSize: 12,
              fontStyle: 'bold',
              fontFamily: 'Inter, Arial, sans-serif',
              fill: c.text,
            })
          );
        } else if (node.op === 'B') {
          group.add(
            new Konva.Rect({
              width: r.w,
              height: r.h,
              cornerRadius: 6,
              fillLinearGradientStartPoint: { x: 0, y: 0 },
              fillLinearGradientEndPoint: { x: 0, y: r.h },
              fillLinearGradientColorStops: [0, c.fillTop, 1, c.fillBottom],
              stroke: c.stroke,
              strokeWidth: 1.8,
            }),
            new Konva.Text({
              width: r.w,
              height: r.h,
              text: formatMathDisplay(node.label),
              fontSize: 13,
              fontStyle: 'bold',
              fontFamily: 'Inter, Arial, sans-serif',
              fill: c.text,
              align: 'center',
              verticalAlign: 'middle',
              padding: 6,
            })
          );
        } else if (node.op === 'P') {
          const d = Math.min(14, r.w * 0.18, r.h * 0.25);
          group.add(
            new Konva.Line({
              points: [0, 0, d, -d, r.w + d, -d, r.w, 0],
              closed: true,
              fill: c.fill,
              stroke: c.stroke,
              strokeWidth: 1.5,
              opacity: 0.88,
            }),
            new Konva.Line({
              points: [r.w, 0, r.w + d, -d, r.w + d, r.h - d, r.w, r.h],
              closed: true,
              fill: c.stroke,
              stroke: c.stroke,
              strokeWidth: 1.5,
              opacity: 0.35,
            }),
            new Konva.Rect({
              width: r.w,
              height: r.h,
              fillLinearGradientStartPoint: { x: 0, y: 0 },
              fillLinearGradientEndPoint: { x: 0, y: r.h },
              fillLinearGradientColorStops: [0, c.fillTop, 1, c.fillBottom],
              stroke: c.stroke,
              strokeWidth: 1.8,
            }),
            new Konva.Text({
              width: r.w,
              height: r.h,
              text: formatMathDisplay(node.label),
              fontSize: 13,
              fontStyle: 'bold',
              fontFamily: 'Inter, Arial, sans-serif',
              fill: c.text,
              align: 'center',
              verticalAlign: 'middle',
              padding: 6,
            })
          );
        } else if (node.op === 'C') {
          const ry = Math.min(10, r.h * 0.2);
          group.add(
            new Konva.Rect({
              y: ry,
              width: r.w,
              height: r.h - ry * 2,
              fillLinearGradientStartPoint: { x: 0, y: 0 },
              fillLinearGradientEndPoint: { x: 0, y: r.h - ry * 2 },
              fillLinearGradientColorStops: [0, c.fillTop, 1, c.fillBottom],
              stroke: c.stroke,
              strokeWidth: 1.8,
            }),
            new Konva.Ellipse({
              x: r.w / 2,
              y: r.h - ry,
              radiusX: r.w / 2,
              radiusY: ry,
              fill: c.fill,
              stroke: c.stroke,
              strokeWidth: 1.8,
            }),
            new Konva.Ellipse({
              x: r.w / 2,
              y: ry,
              radiusX: r.w / 2,
              radiusY: ry,
              fill: c.fill,
              stroke: c.stroke,
              strokeWidth: 1.8,
            }),
            new Konva.Text({
              y: ry,
              width: r.w,
              height: r.h - ry,
              text: formatMathDisplay(node.label),
              fontSize: 13,
              fontStyle: 'bold',
              fontFamily: 'Inter, Arial, sans-serif',
              fill: c.text,
              align: 'center',
              verticalAlign: 'middle',
              padding: 6,
            })
          );
        } else if (node.op === 'O') {
          group.add(
            new Konva.Ellipse({
              x: r.w / 2,
              y: r.h / 2,
              radiusX: r.w / 2,
              radiusY: r.h / 2,
              fill: c.fill,
              stroke: c.stroke,
              strokeWidth: 1.8,
            }),
            new Konva.Text({
              width: r.w,
              height: r.h,
              text: formatMathDisplay(node.label),
              fontSize: 13,
              fontStyle: 'bold',
              fontFamily: 'Inter, Arial, sans-serif',
              fill: c.text,
              align: 'center',
              verticalAlign: 'middle',
              padding: 6,
            })
          );
        } else if (node.op === 'D') {
          group.add(
            new Konva.Line({
              points: [r.w / 2, 0, r.w, r.h / 2, r.w / 2, r.h, 0, r.h / 2],
              closed: true,
              fill: c.fill,
              stroke: c.stroke,
              strokeWidth: 1.8,
            }),
            new Konva.Text({
              width: r.w,
              height: r.h,
              text: formatMathDisplay(node.label),
              fontSize: 12,
              fontStyle: 'bold',
              fontFamily: 'Inter, Arial, sans-serif',
              fill: c.text,
              align: 'center',
              verticalAlign: 'middle',
              padding: 8,
            })
          );
        } else if (node.op === 'T') {
          group.add(
            new Konva.Text({
              width: r.w,
              height: r.h,
              text: formatMathDisplay(node.label),
              fontSize: 13,
              fontFamily: 'Inter, Arial, sans-serif',
              fill: c.text,
              align: 'center',
              verticalAlign: 'middle',
            })
          );
        }

        group.on('click tap', (e) => {
          e.cancelBubble = true;
          onSelect(node.id);
        });

        group.on('dragend', () => {
          const nx = snap(group.x(), gridSize);
          const ny = snap(group.y(), gridSize);
          onNodeMoveResize(node.id, nx, ny);
        });

        group.on('transformend', () => {
          const nx = snap(group.x(), gridSize);
          const ny = snap(group.y(), gridSize);
          const nw = snap(r.w * group.scaleX(), Math.max(1, gridSize / 2));
          const nh = snap(r.h * group.scaleY(), Math.max(1, gridSize / 2));
          group.scaleX(1);
          group.scaleY(1);
          onNodeMoveResize(node.id, nx, ny, nw, nh);
        });

        contentLayer.add(group);
        shapeGroups.set(node.id, group);
      }

      const tr = new Konva.Transformer({
        rotateEnabled: false,
        keepRatio: false,
        borderStroke: '#2563EB',
        anchorStroke: '#2563EB',
        anchorFill: '#FFFFFF',
        anchorSize: 8,
      });
      trRef.current = tr;
      contentLayer.add(tr);

      if (selectedId && shapeGroups.has(selectedId)) {
        const target = shapeGroups.get(selectedId)!;
        const targetNode = program.nodes.find((n) => 'id' in n && n.id === selectedId);
        tr.resizeEnabled(targetNode?.op !== 'T');
        tr.nodes([target]);
      }

      stage.add(contentLayer);
      stage.draw();

      return () => {
        stage.destroy();
        stageRef.current = null;
        trRef.current = null;
      };
    }, [program, boxes, selectedId, gridSize, zoom, onSelect, onNodeMoveResize]);

    return (
      <div
        ref={containerRef}
        style={{
          display: 'inline-block',
          boxShadow: '0 4px 20px rgba(15, 23, 42, 0.12)',
          borderRadius: 4,
          overflow: 'hidden',
        }}
      />
    );
  }
);