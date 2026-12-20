// ============================================================
// 歩行領域エディタ
//
// 会場マップ画像から歩ける領域・通路グラフ・スペース区切りを抽出し、
// 結果を重ねて確認・手修正して会場マップに保存する画面。
// 抽出は Web Worker（lib/walkable/worker.ts）で行う。
// ============================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import {
  ArrowLeftRight, Brush, Eraser, Footprints, Hash, Loader2, MapPin, MapPinned, Minus, Plus, Route, Save, Trash2, Wand2, X,
} from 'lucide-react';
import { venueMapsApi } from '../../lib/api';
import { circlesApi } from '../../lib/api';
import type { Circle, VenueMap } from '../../types';
import {
  decodeGraph, decodeMask, decodeSpaces, encodeGraph, encodeMask, encodeSpaces,
  buildSpaceIndex, graphToPercent, planRoute,
  type ExtractOptions, type Island, type IslandLabels, type Point, type SpaceCell, type VenueWalkData, type WalkGraph,
} from '../../lib/walkable';
import { dataUrlToImageData, extractInWorker, rebuildInWorker } from '../../lib/walkable/client';
import { useDialogAccessibility } from '../../hooks/useDialogAccessibility';

type Mode = 'seed' | 'paintWalk' | 'paintBlock' | 'testRoute' | 'label';

interface EditorResult {
  width: number;
  height: number;
  walk: Uint8Array;
  graph: WalkGraph;
  cells: SpaceCell[];
  islands: Island[];
  stats: Record<string, number | null>;
}

interface Props {
  map: VenueMap;
  /** この即売会・ホールのサークル（ピンの自動配置に使う） */
  circles: Circle[];
  onClose: () => void;
}

/** 画像を Worker に渡すときの長辺。抽出は内部でさらに maxDimension まで縮める */
const SOURCE_MAX_SIDE = 2400;

const QUALITY: { value: number; label: string }[] = [
  { value: 900, label: '速い' },
  { value: 1200, label: '標準' },
  { value: 1600, label: '細かい' },
];

function fromSaved(data: VenueWalkData): EditorResult {
  const mask = decodeMask(data.mask);
  const graph = decodeGraph(data.graph);
  const spaces = data.spaces ? decodeSpaces(data.spaces) : { cells: [], islands: [] };
  return {
    width: data.width,
    height: data.height,
    walk: mask.data,
    graph,
    cells: spaces.cells,
    islands: spaces.islands,
    stats: { nodes: graph.nodes.length, edges: graph.edges.length, cells: spaces.cells.length, islands: spaces.islands.length },
  };
}

function islandColor(id: number, alpha: number): string {
  return `hsla(${(id * 137.5) % 360}, 85%, 60%, ${alpha})`;
}

export const WalkableEditor: React.FC<Props> = ({ map, circles, onClose }) => {
  const queryClient = useQueryClient();
  // Esc でも未保存の確認を通すため、最新の handleClose を ref 経由で呼ぶ
  const closeRef = useRef<() => void>(onClose);
  const dialogRef = useDialogAccessibility<HTMLDivElement>(() => closeRef.current());
  const saved = map.walkData ?? null;
  const savedOptions = (saved?.options ?? {}) as ExtractOptions;

  const [imageData, setImageData] = useState<ImageData | null>(null);
  const [result, setResult] = useState<EditorResult | null>(() => (saved ? fromSaved(saved) : null));
  const [seed, setSeed] = useState<Point | null>(saved?.seed ?? null);
  const [binarization, setBinarization] = useState<'otsu' | 'sauvola'>(savedOptions.binarization ?? 'otsu');
  const [autoThreshold, setAutoThreshold] = useState(savedOptions.threshold == null);
  const [threshold, setThreshold] = useState(savedOptions.threshold ?? 160);
  const [textSize, setTextSize] = useState(savedOptions.textMaxSizeRatio ?? 0.012);
  const [minClearance, setMinClearance] = useState(savedOptions.minClearance ?? 1.5);
  const [quality, setQuality] = useState(savedOptions.maxDimension ?? 1200);
  const [mode, setMode] = useState<Mode>('seed');
  const [brush, setBrush] = useState(12);
  const [zoom, setZoom] = useState(1);
  const [showWalk, setShowWalk] = useState(true);
  const [showGraph, setShowGraph] = useState(true);
  const [showSpaces, setShowSpaces] = useState(true);
  const [maskEdited, setMaskEdited] = useState(false);
  const [edited, setEdited] = useState(saved?.edited ?? false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [routeEnds, setRouteEnds] = useState<Point[]>([]);
  const [labels, setLabels] = useState<IslandLabels>(saved?.labels ?? {});
  const [selectedIsland, setSelectedIsland] = useState<number | null>(null);
  const [overwritePins, setOverwritePins] = useState(false);
  const [placeReport, setPlaceReport] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const maskLayerRef = useRef<HTMLCanvasElement | null>(null);
  const painting = useRef(false);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    dataUrlToImageData(map.imageDataUrl, SOURCE_MAX_SIDE)
      .then(d => { if (!cancelled) setImageData(d); })
      .catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); });
    return () => { cancelled = true; };
  }, [map.imageDataUrl]);

  const options = useMemo<ExtractOptions>(() => ({
    maxDimension: quality,
    binarization,
    threshold: binarization === 'otsu' && !autoThreshold ? threshold : undefined,
    textMaxSizeRatio: textSize,
    minClearance,
    seed: seed ?? undefined,
  }), [quality, binarization, autoThreshold, threshold, textSize, minClearance, seed]);

  // ── 描画 ────────────────────────────────────────────────────────────────

  /** 歩行領域のマスクを半透明の緑で塗ったレイヤーを作り直す */
  const rebuildMaskLayer = useCallback((r: EditorResult) => {
    const layer = maskLayerRef.current ?? document.createElement('canvas');
    layer.width = r.width;
    layer.height = r.height;
    const g = layer.getContext('2d')!;
    const img = g.createImageData(r.width, r.height);
    for (let i = 0; i < r.walk.length; i++) {
      if (!r.walk[i]) continue;
      const p = i * 4;
      img.data[p] = 16;
      img.data[p + 1] = 185;
      img.data[p + 2] = 129;
      img.data[p + 3] = 90;
    }
    g.putImageData(img, 0, 0);
    maskLayerRef.current = layer;
  }, []);

  const spaceIndex = useMemo(
    () => (result ? buildSpaceIndex(result.cells, result.islands, labels) : null),
    [result, labels],
  );

  const routePath = useMemo(() => {
    if (!result || routeEnds.length < 2) return null;
    const plan = planRoute(result.graph, {
      strategy: 'shortest',
      start: routeEnds[0],
      stops: [{ id: 'b', ...routeEnds[1] }],
      walk: { width: result.width, height: result.height, data: result.walk },
    });
    return plan.legs[0] ? { points: plan.legs[0].points, length: plan.totalLength } : null;
  }, [result, routeEnds]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = result?.width ?? imageData?.width ?? 1;
    const h = result?.height ?? imageData?.height ?? 1;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const g = canvas.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    const lw = Math.max(1, w / 600);

    if (result) {
      if (showWalk && maskLayerRef.current) g.drawImage(maskLayerRef.current, 0, 0);
      if (showSpaces) {
        for (const isl of result.islands) {
          g.strokeStyle = islandColor(isl.id, 0.95);
          g.fillStyle = islandColor(isl.id, 0.18);
          g.lineWidth = lw;
          isl.cellIds.forEach((cid, k) => {
            const c = result.cells[cid];
            g.fillRect(c.x0, c.y0, c.x1 - c.x0 + 1, c.y1 - c.y0 + 1);
            g.strokeRect(c.x0 + 0.5, c.y0 + 0.5, c.x1 - c.x0, c.y1 - c.y0);
            if (k === 0) {
              // 並び順の起点に印を付ける
              g.beginPath();
              g.arc((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, Math.max(2, (c.x1 - c.x0) / 4), 0, Math.PI * 2);
              g.fillStyle = islandColor(isl.id, 0.95);
              g.fill();
              g.fillStyle = islandColor(isl.id, 0.18);
            }
          });
        }
      }
      if (showSpaces && spaceIndex) {
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        for (const [cellId, label] of spaceIndex.numberOfCell) {
          const c = result.cells[cellId];
          const size = Math.max(6, Math.min((c.y1 - c.y0) * 0.6, (c.x1 - c.x0) * 0.5));
          g.font = `bold ${size}px sans-serif`;
          g.fillStyle = 'rgba(255,255,255,0.95)';
          g.strokeStyle = 'rgba(0,0,0,0.85)';
          g.lineWidth = Math.max(1, size / 5);
          const text = String(label.number).padStart(2, '0');
          g.strokeText(text, (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2);
          g.fillText(text, (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2);
        }
        for (const isl of result.islands) {
          const label = labels[isl.id];
          if (!label?.block) continue;
          const first = result.cells[isl.cellIds[label.startIndex]];
          if (!first) continue;
          const size = Math.max(10, (first.y1 - first.y0) * 1.1);
          g.font = `bold ${size}px sans-serif`;
          g.fillStyle = islandColor(isl.id, 1);
          g.strokeStyle = 'rgba(0,0,0,0.9)';
          g.lineWidth = Math.max(2, size / 6);
          g.strokeText(label.block, first.anchor.x, first.anchor.y);
          g.fillText(label.block, first.anchor.x, first.anchor.y);
        }
        if (selectedIsland != null && result.islands[selectedIsland]) {
          g.strokeStyle = 'rgba(255,255,255,0.95)';
          g.lineWidth = lw * 2.5;
          for (const cid of result.islands[selectedIsland].cellIds) {
            const c = result.cells[cid];
            g.strokeRect(c.x0 - 1, c.y0 - 1, c.x1 - c.x0 + 2, c.y1 - c.y0 + 2);
          }
        }
      }
      if (showGraph) {
        g.strokeStyle = 'rgba(249, 115, 22, 0.95)';
        g.lineWidth = lw * 1.5;
        g.lineJoin = 'round';
        for (const e of result.graph.edges) {
          if (e.path.length < 2) continue;
          g.beginPath();
          g.moveTo(e.path[0].x, e.path[0].y);
          for (let i = 1; i < e.path.length; i++) g.lineTo(e.path[i].x, e.path[i].y);
          g.stroke();
        }
        g.fillStyle = 'rgba(250, 250, 250, 0.95)';
        for (const n of result.graph.nodes) {
          g.beginPath();
          g.arc(n.x, n.y, lw * 2, 0, Math.PI * 2);
          g.fill();
        }
      }
      if (routePath) {
        g.strokeStyle = 'rgba(59, 130, 246, 1)';
        g.lineWidth = lw * 3;
        g.beginPath();
        routePath.points.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
        g.stroke();
      }
      g.fillStyle = 'rgba(59, 130, 246, 1)';
      for (const p of routeEnds) {
        g.beginPath();
        g.arc(p.x, p.y, lw * 4, 0, Math.PI * 2);
        g.fill();
      }
    }

    if (seed) {
      const sx = (seed.x / 100) * (w - 1);
      const sy = (seed.y / 100) * (h - 1);
      g.fillStyle = 'rgba(236, 72, 153, 1)';
      g.strokeStyle = '#fff';
      g.lineWidth = lw;
      g.beginPath();
      g.arc(sx, sy, lw * 5, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
  }, [result, imageData, showWalk, showGraph, showSpaces, seed, routePath, routeEnds, spaceIndex, labels, selectedIsland]);

  useEffect(() => { draw(); }, [draw]);

  useEffect(() => {
    if (result) {
      rebuildMaskLayer(result);
      draw();
    }
    // マスクの作り直しは result が差し替わったときだけ（塗りは requestRedraw 経由）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const requestRedraw = () => {
    if (rafRef.current != null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (result) rebuildMaskLayer(result);
      draw();
    });
  };

  // ── 操作 ────────────────────────────────────────────────────────────────

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    const w = result?.width ?? imageData?.width ?? 1;
    const h = result?.height ?? imageData?.height ?? 1;
    return { percent: { x: px * 100, y: py * 100 }, graph: { x: px * (w - 1), y: py * (h - 1) } };
  };

  const paintAt = (p: Point) => {
    if (!result) return;
    const value = mode === 'paintWalk' ? 1 : 0;
    const r = brush / 2;
    const { width: w, height: h, walk } = result;
    const x0 = Math.max(0, Math.floor(p.x - r));
    const x1 = Math.min(w - 1, Math.ceil(p.x + r));
    const y0 = Math.max(0, Math.floor(p.y - r));
    const y1 = Math.min(h - 1, Math.ceil(p.y + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if ((x - p.x) ** 2 + (y - p.y) ** 2 <= r * r) walk[y * w + x] = value;
      }
    }
    setMaskEdited(true);
    setEdited(true);
    setDirty(true);
    requestRedraw();
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasPoint(e);
    if (mode === 'seed') {
      setSeed(pt.percent);
      setDirty(true);
      return;
    }
    if (mode === 'testRoute') {
      if (!result) return;
      setRouteEnds(prev => (prev.length >= 2 ? [pt.graph] : [...prev, pt.graph]));
      return;
    }
    if (mode === 'label') {
      if (!result) return;
      const m = 1;
      const cell = result.cells.find(c =>
        pt.graph.x >= c.x0 - m && pt.graph.x <= c.x1 + m && pt.graph.y >= c.y0 - m && pt.graph.y <= c.y1 + m);
      if (!cell) { setSelectedIsland(null); return; }
      const isl = result.islands[cell.islandId];
      const prev = labels[isl.id];
      setLabels({
        ...labels,
        [isl.id]: {
          block: prev?.block ?? '',
          startIndex: isl.cellIds.indexOf(cell.id),
          forward: prev?.forward ?? true,
          firstNumber: prev?.firstNumber ?? 1,
        },
      });
      setSelectedIsland(isl.id);
      setDirty(true);
      return;
    }
    if (!result) return;
    painting.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    paintAt(pt.graph);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!painting.current) return;
    paintAt(toCanvasPoint(e).graph);
  };

  const onPointerUp = () => { painting.current = false; };

  const runExtract = async () => {
    if (!imageData) return;
    setBusy('抽出しています…');
    setError(null);
    try {
      const r = await extractInWorker(imageData, options);
      setResult({
        width: r.width,
        height: r.height,
        walk: r.walk,
        graph: r.graph,
        cells: r.spaces?.cells ?? [],
        islands: r.spaces?.islands ?? [],
        stats: r.stats,
      });
      setMaskEdited(false);
      setEdited(false);
      setDirty(true);
      setRouteEnds([]);
      // 島の番号が変わりうるので、付けたラベルは付け直してもらう
      setLabels({});
      setSelectedIsland(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const runRebuild = async () => {
    if (!result) return;
    setBusy('通路を作り直しています…');
    setError(null);
    try {
      const r = await rebuildInWorker({ width: result.width, height: result.height, data: result.walk }, options);
      setResult({ ...result, walk: r.walk, graph: r.graph, stats: { ...result.stats, ...r.stats } });
      setMaskEdited(false);
      setDirty(true);
      setRouteEnds([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const save = async (): Promise<boolean> => {
    if (!result) return false;
    setBusy('保存しています…');
    setError(null);
    try {
      const { seed: _seed, ...rest } = options;
      void _seed;
      const walkData: VenueWalkData = {
        version: 1,
        width: result.width,
        height: result.height,
        seed: seed ?? undefined,
        options: rest as Record<string, unknown>,
        mask: encodeMask({ width: result.width, height: result.height, data: result.walk }),
        graph: encodeGraph(result.graph),
        spaces: encodeSpaces(result.cells, result.islands),
        labels,
        edited,
        createdAt: Date.now(),
      };
      await venueMapsApi.update(map.id, { walkData });
      await queryClient.invalidateQueries({ queryKey: ['venueMaps'] });
      setDirty(false);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const updateLabel = (patch: Partial<IslandLabels[number]>) => {
    if (selectedIsland == null) return;
    const prev = labels[selectedIsland];
    if (!prev) return;
    setLabels({ ...labels, [selectedIsland]: { ...prev, ...patch } });
    setDirty(true);
  };

  const removeLabel = () => {
    if (selectedIsland == null) return;
    const next = { ...labels };
    delete next[selectedIsland];
    setLabels(next);
    setSelectedIsland(null);
    setDirty(true);
  };

  /** ブロック・番号がわかるサークルを、ラベル付けしたスペースへ自動で配置する */
  const placePins = async () => {
    if (!result || !spaceIndex) return;
    if (maskEdited) return;
    if (!(await save())) return;
    setBusy('ピンを置いています…');
    setPlaceReport(null);
    try {
      const targets = circles.filter(c => c.block && c.number && (overwritePins || c.mapX == null));
      const missing: string[] = [];
      const updates: Promise<unknown>[] = [];
      for (const c of targets) {
        const loc = spaceIndex.locate(c.block, c.number);
        if (!loc) { missing.push(`${c.block}-${c.number}`); continue; }
        const p = graphToPercent(result, loc.pin);
        updates.push(circlesApi.update(c.id, { mapX: p.x, mapY: p.y, mapPage: map.page ?? 1 }));
      }
      await Promise.all(updates);
      await queryClient.invalidateQueries({ queryKey: ['circles'] });
      const skipped = circles.length - targets.length;
      setPlaceReport(
        `${updates.length} 件のピンを置きました。` +
        (missing.length ? `見つからなかったスペース ${missing.length} 件: ${missing.slice(0, 8).join('、')}${missing.length > 8 ? ' ほか' : ''}。` : '') +
        (skipped ? `ピン済みなどで ${skipped} 件は対象外です。` : ''),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const clearSaved = async () => {
    setBusy('削除しています…');
    try {
      await venueMapsApi.update(map.id, { walkData: null });
      await queryClient.invalidateQueries({ queryKey: ['venueMaps'] });
      setResult(null);
      setDirty(false);
      setRouteEnds([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const handleClose = () => {
    if (dirty && !window.confirm('保存していない変更があります。閉じますか？')) return;
    onClose();
  };
  closeRef.current = handleClose;

  // ── 表示 ────────────────────────────────────────────────────────────────

  const modeButtons: { value: Mode; label: string; icon: React.ReactNode; needsResult: boolean }[] = [
    { value: 'seed', label: '歩ける場所', icon: <MapPin className="w-4 h-4" />, needsResult: false },
    { value: 'paintWalk', label: '歩けるに塗る', icon: <Brush className="w-4 h-4" />, needsResult: true },
    { value: 'paintBlock', label: '歩けないに塗る', icon: <Eraser className="w-4 h-4" />, needsResult: true },
    { value: 'testRoute', label: '経路を試す', icon: <Route className="w-4 h-4" />, needsResult: true },
    { value: 'label', label: '島に番号', icon: <Hash className="w-4 h-4" />, needsResult: true },
  ];

  const hint =
    mode === 'seed' ? '通路のどこか 1 点をタップすると、そこにつながる領域を歩ける場所として抽出します。'
    : mode === 'testRoute' ? '2 点をタップすると、その間の最短経路を青で表示します。'
    : mode === 'label' ? '島の中で「1 番」（または開始番号）のスペースをタップし、ブロック名と数える向きを決めます。'
    : '抽出が崩れた所をなぞって直し、「通路を作り直す」で通路グラフに反映します。';

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-zinc-950/95 flex flex-col" ref={dialogRef} role="dialog" aria-modal="true" aria-label="通路の抽出" tabIndex={-1}>
      {/* ヘッダー */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-zinc-800 bg-zinc-900">
        <Footprints className="w-4 h-4 text-emerald-400" />
        <h2 className="text-sm font-semibold text-zinc-100">通路の抽出（{map.hall}{(map.page ?? 1) > 1 ? ` p.${map.page}` : ''}）</h2>
        <div className="ml-auto flex items-center gap-1.5">
          {saved && (
            <button
              onClick={clearSaved}
              disabled={!!busy}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-400 hover:text-red-300 bg-zinc-800 hover:bg-red-950 rounded-md disabled:opacity-40"
              title="保存した抽出結果を削除"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => { void save(); }}
            disabled={!result || !!busy || maskEdited}
            title={maskEdited ? '先に「通路を作り直す」を押してください' : '会場マップに保存'}
            className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-zinc-950 bg-emerald-400 hover:bg-emerald-300 rounded-md disabled:opacity-40"
          >
            <Save className="w-3.5 h-3.5" />保存
          </button>
          <button onClick={handleClose} className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-md" aria-label="閉じる">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* 地図 */}
        <div className="flex-1 min-h-0 overflow-auto bg-zinc-950 relative">
          <div className="relative mx-auto" style={{ width: `${zoom * 100}%` }}>
            <img src={map.imageDataUrl} alt="" className="block w-full h-auto select-none" draggable={false} />
            <canvas
              ref={canvasRef}
              className={clsx('absolute inset-0 w-full h-full touch-none', mode === 'seed' || mode === 'testRoute' ? 'cursor-crosshair' : 'cursor-cell')}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            />
          </div>
          {busy && (
            <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/50 pointer-events-none">
              <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-zinc-200">
                <Loader2 className="w-4 h-4 animate-spin" />{busy}
              </div>
            </div>
          )}
        </div>

        {/* 操作パネル */}
        <div className="lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-zinc-800 bg-zinc-900 overflow-y-auto max-h-[45vh] lg:max-h-none p-3 space-y-4 text-xs text-zinc-300">
          <section className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              {modeButtons.map(b => (
                <button
                  key={b.value}
                  onClick={() => setMode(b.value)}
                  disabled={b.needsResult && !result}
                  aria-pressed={mode === b.value}
                  className={clsx(
                    'flex items-center gap-1.5 px-2 py-2 rounded-md border transition-colors disabled:opacity-40',
                    mode === b.value ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300' : 'bg-zinc-800 border-zinc-700 hover:bg-zinc-700',
                  )}
                >
                  {b.icon}{b.label}
                </button>
              ))}
            </div>
            <p className="text-zinc-500 leading-relaxed">{hint}</p>
            {(mode === 'paintWalk' || mode === 'paintBlock') && (
              <label className="flex items-center gap-2">
                <span className="w-16 shrink-0">ブラシ</span>
                <input type="range" min={2} max={60} value={brush} onChange={e => setBrush(Number(e.target.value))} className="flex-1" />
                <span className="w-8 text-right tabular-nums">{brush}</span>
              </label>
            )}
            {mode === 'testRoute' && routePath && (
              <p className="text-blue-300">経路の長さ: {Math.round(routePath.length)} px</p>
            )}
            {mode === 'label' && selectedIsland != null && labels[selectedIsland] && (
              <div className="space-y-2 rounded-md border border-zinc-700 p-2">
                <label className="flex items-center gap-2">
                  <span className="w-16 shrink-0">ブロック</span>
                  <input
                    autoFocus
                    value={labels[selectedIsland].block}
                    onChange={e => updateLabel({ block: e.target.value })}
                    placeholder="例: A / あ / ア"
                    className="flex-1 min-w-0 bg-zinc-800 border border-zinc-700 rounded px-2 py-1"
                  />
                </label>
                <label className="flex items-center gap-2">
                  <span className="w-16 shrink-0">開始番号</span>
                  <input
                    type="number"
                    min={1}
                    value={labels[selectedIsland].firstNumber}
                    onChange={e => updateLabel({ firstNumber: Math.max(1, Number(e.target.value) || 1) })}
                    className="w-20 bg-zinc-800 border border-zinc-700 rounded px-2 py-1"
                  />
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => updateLabel({ forward: !labels[selectedIsland].forward })}
                    className="flex items-center gap-1 px-2 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />数える向きを反転
                  </button>
                  <button onClick={removeLabel} className="ml-auto px-2 py-1.5 rounded-md text-red-400 hover:bg-red-950">外す</button>
                </div>
                <p className="text-zinc-500">島の外周を回る順に番号が付きます。地図の印刷と番号が合っているか確かめてください。</p>
              </div>
            )}
          </section>

          {result && Object.keys(labels).length > 0 && (
            <section className="space-y-2">
              <h3 className="text-zinc-400 font-medium">ピンの自動配置</h3>
              <p className="text-zinc-500 leading-relaxed">
                このホールのサークル {circles.length} 件のうち、ブロック・番号が番号付けした島にあるものへピンを置きます（保存も同時に行います）。
              </p>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={overwritePins} onChange={e => setOverwritePins(e.target.checked)} />
                <span>ピンを置き済みのサークルも置き直す</span>
              </label>
              <button
                onClick={() => { void placePins(); }}
                disabled={!!busy || maskEdited}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-violet-400 text-zinc-950 font-medium hover:bg-violet-300 disabled:opacity-40"
              >
                <MapPinned className="w-4 h-4" />ブロック・番号からピンを置く
              </button>
              {placeReport && <p className="text-violet-200 leading-relaxed">{placeReport}</p>}
            </section>
          )}

          <section className="space-y-2">
            <button
              onClick={runExtract}
              disabled={!imageData || !!busy}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-zinc-100 text-zinc-900 font-medium hover:bg-white disabled:opacity-40"
            >
              <Wand2 className="w-4 h-4" />{result ? 'この設定で抽出し直す' : '抽出する'}
            </button>
            {maskEdited && (
              <button
                onClick={runRebuild}
                disabled={!!busy}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-orange-500/90 text-zinc-950 font-medium hover:bg-orange-400 disabled:opacity-40"
              >
                <Route className="w-4 h-4" />通路を作り直す
              </button>
            )}
            {!seed && <p className="text-amber-400/90">「歩ける場所」で通路を 1 点タップしておくと、ホールの外の余白を拾いにくくなります。</p>}
          </section>

          <section className="space-y-2">
            <h3 className="text-zinc-400 font-medium">抽出の設定</h3>
            <label className="flex items-center gap-2">
              <span className="w-16 shrink-0">画像</span>
              <select value={binarization} onChange={e => setBinarization(e.target.value as 'otsu' | 'sauvola')} className="flex-1 bg-zinc-800 border border-zinc-700 rounded px-2 py-1">
                <option value="otsu">PDF・画像（くっきり）</option>
                <option value="sauvola">写真・スキャン（ムラあり）</option>
              </select>
            </label>
            {binarization === 'otsu' && (
              <div className="space-y-1">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={autoThreshold} onChange={e => setAutoThreshold(e.target.checked)} />
                  <span>線の濃さを自動で判定</span>
                </label>
                {!autoThreshold && (
                  <label className="flex items-center gap-2">
                    <span className="w-16 shrink-0">線の濃さ</span>
                    <input type="range" min={30} max={240} value={threshold} onChange={e => setThreshold(Number(e.target.value))} className="flex-1" />
                    <span className="w-8 text-right tabular-nums">{threshold}</span>
                  </label>
                )}
              </div>
            )}
            <label className="flex items-center gap-2">
              <span className="w-16 shrink-0">文字の除去</span>
              <input type="range" min={0.004} max={0.03} step={0.001} value={textSize} onChange={e => setTextSize(Number(e.target.value))} className="flex-1" />
              <span className="w-8 text-right tabular-nums">{(textSize * 100).toFixed(1)}</span>
            </label>
            <label className="flex items-center gap-2">
              <span className="w-16 shrink-0">狭い隙間</span>
              <input type="range" min={0} max={6} step={0.5} value={minClearance} onChange={e => setMinClearance(Number(e.target.value))} className="flex-1" />
              <span className="w-8 text-right tabular-nums">{minClearance}</span>
            </label>
            <label className="flex items-center gap-2">
              <span className="w-16 shrink-0">精度</span>
              <select value={quality} onChange={e => setQuality(Number(e.target.value))} className="flex-1 bg-zinc-800 border border-zinc-700 rounded px-2 py-1">
                {QUALITY.map(q => <option key={q.value} value={q.value}>{q.label}（{q.value}px）</option>)}
              </select>
            </label>
          </section>

          <section className="space-y-2">
            <h3 className="text-zinc-400 font-medium">表示</h3>
            <div className="flex flex-wrap gap-3">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={showWalk} onChange={e => setShowWalk(e.target.checked)} /><span className="text-emerald-400">歩行領域</span></label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={showGraph} onChange={e => setShowGraph(e.target.checked)} /><span className="text-orange-400">通路グラフ</span></label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={showSpaces} onChange={e => setShowSpaces(e.target.checked)} /><span className="text-violet-300">スペース</span></label>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-16 shrink-0">拡大</span>
              <button onClick={() => setZoom(z => Math.max(1, z / 1.5))} className="p-1.5 bg-zinc-800 rounded hover:bg-zinc-700" aria-label="縮小"><Minus className="w-3.5 h-3.5" /></button>
              <span className="w-10 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom(z => Math.min(6, z * 1.5))} className="p-1.5 bg-zinc-800 rounded hover:bg-zinc-700" aria-label="拡大"><Plus className="w-3.5 h-3.5" /></button>
            </div>
          </section>

          {result && (
            <section className="space-y-1 text-zinc-500">
              <h3 className="text-zinc-400 font-medium">結果</h3>
              <p>通路グラフ: 分岐 {result.graph.nodes.length} ・ 区間 {result.graph.edges.length}</p>
              <p>スペース: {result.cells.length} ・ 島 {result.islands.length}</p>
              {result.stats.millis != null && <p>処理時間: {result.stats.millis} ms</p>}
              <p>番号付けした島: {Object.values(labels).filter(l => l.block).length}</p>
              <p className="leading-relaxed">島の中の丸印は並び順の起点です。「島に番号」で島ごとにブロック名と番号を付けられます。</p>
            </section>
          )}

          {error && <p className="text-red-400">{error}</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default WalkableEditor;
