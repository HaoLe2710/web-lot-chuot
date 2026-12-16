'use client';

import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, RoundedBox } from '@react-three/drei';
import { RotateCcw, Upload, Undo2, Redo2, ZoomIn, ZoomOut, FlipHorizontal2, FlipVertical2, Ruler, ShoppingBag, Search, Check } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { PublicProduct } from '@pod/global';
import { formatVnd } from '@pod/global';
import { IPHONE_MODEL_GROUPS, IPHONE_MODELS, type IphoneModel } from '../lib/iphone-model-registry';
import { addPreviewCartItem } from '../lib/preview-cart-store';
import type { CommerceItem } from '../lib/commerce-fixtures';

type Mode = '2d' | '3d' | 'desk';
type Design = { source: string | null; x: number; y: number; scale: number; rotation: number; flipX: boolean; flipY: boolean };
type MatDimensions = { length: number; width: number; thickness: number };
const initialDesign: Design = { source: null, x: 0, y: 0, scale: 1, rotation: 0, flipX: false, flipY: false };

export function matPhysicalDimensions(dimensions: MatDimensions) {
  return { length: dimensions.length / 1000, width: dimensions.width / 1000, thickness: dimensions.thickness / 1000 };
}

function productKind(product: PublicProduct): 'mat' | 'case' | null {
  const value = `${product.productType.code} ${product.productType.name} ${product.slug}`.toLowerCase();
  if (value.includes('phone') || value.includes('iphone') || value.includes('case') || value.includes('ốp')) return 'case';
  if (value.includes('mat') || value.includes('mouse') || value.includes('desk') || value.includes('chuot') || value.includes('chuột')) return 'mat';
  return null;
}

export function isCustomizableProduct(product: PublicProduct): boolean {
  return productKind(product) !== null;
}

function metadataNumber(product: PublicProduct, codes: string[], fallback: number): number {
  const field = product.metadata.find((item) => codes.includes(item.code.toLowerCase()));
  return typeof field?.value === 'number' ? field.value : Number(field?.value) || fallback;
}

function DesignSurface({ design, aspectRatio, compact = false, onSurface, onDrag }: Readonly<{ design: Design; aspectRatio: number; compact?: boolean; onSurface: (canvas: HTMLCanvasElement) => void; onDrag: (dx: number, dy: number) => void }>) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    canvas.width = 1024;
    canvas.height = 1024;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#e8eefb';
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (!design.source) {
      context.fillStyle = '#d9dde3';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#68717c';
      context.font = '600 34px Arial';
      context.textAlign = 'center';
      context.fillText('Tải ảnh để bắt đầu', 512, 500);
      onSurface(canvas);
      return;
    }
    const image = new Image();
    image.crossOrigin = 'anonymous';
    let cancelled = false;
    image.onload = () => {
      if (cancelled) return;
      context.save();
      context.translate(512 + design.x * 4, 512 + design.y * 4);
      context.rotate((design.rotation * Math.PI) / 180);
      context.scale((design.flipX ? -1 : 1) * design.scale, (design.flipY ? -1 : 1) * design.scale);
      const ratio = Math.max(1024 / image.width, 1024 / image.height);
      context.drawImage(image, -image.width * ratio / 2, -image.height * ratio / 2, image.width * ratio, image.height * ratio);
      context.restore();
      onSurface(canvas);
    };
    image.src = design.source;
    return () => { cancelled = true; };
  }, [design, onSurface]);
  return <div className={`customizer-2d-surface${compact ? ' customizer-2d-surface--compact' : ''}`} style={{ aspectRatio: `${aspectRatio}` }}><div className="customizer-print-boundary"><canvas ref={ref} className="h-full w-full cursor-move object-cover" aria-label="Vùng in 2D" onPointerDown={(event) => { dragRef.current = { x: event.clientX, y: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={(event) => { const start = dragRef.current; if (!start) return; onDrag((event.clientX - start.x) / 4, (event.clientY - start.y) / 4); dragRef.current = { x: event.clientX, y: event.clientY }; }} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }} /></div></div>;
}

function CameraFraming({ kind }: Readonly<{ kind: 'mat' | 'case' }>) {
  const { camera } = useThree();
  useEffect(() => {
    camera.position.set(0, kind === 'mat' ? 5.5 : 18, kind === 'mat' ? 8.8 : -5);
    camera.lookAt(0, 0, 0);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = kind === 'mat' ? 42 : 32;
      camera.zoom = kind === 'mat' ? 1 : 0.42;
    }
    camera.updateProjectionMatrix();
  }, [camera, kind]);
  return null;
}

function MatModel({ artwork, dimensions, artworkRevision }: Readonly<{ artwork: HTMLCanvasElement | null; dimensions: MatDimensions; artworkRevision: number }>) {
  const texture = useMemo(() => artwork ? new THREE.CanvasTexture(artwork) : null, [artwork, artworkRevision]);
  useEffect(() => () => texture?.dispose(), [texture]);
  const physical = matPhysicalDimensions(dimensions);
  const lengthMeters = Math.max(0.1, physical.length);
  const widthMeters = Math.max(0.1, physical.width);
  const thicknessMeters = Math.max(0.001, physical.thickness);
  const lengthScene = lengthMeters * 10;
  const widthScene = widthMeters * 10;
  const thicknessScene = thicknessMeters * 10;
  return <>
    <mesh position={[0, 0, 0]} receiveShadow castShadow>
      <boxGeometry args={[lengthScene, thicknessScene, widthScene]} />
      <meshStandardMaterial color={texture ? '#ffffff' : '#d8dde4'} roughness={0.88} map={texture} />
    </mesh>
    <mesh position={[0, -thicknessScene * 0.42, 0]} receiveShadow>
      <boxGeometry args={[lengthScene + 0.025, Math.max(0.008, thicknessScene * 0.45), widthScene + 0.025]} />
      <meshStandardMaterial color="#10141d" roughness={0.96} />
    </mesh>
  </>;
}

function CaseModel({ artwork, model }: Readonly<{ artwork: HTMLCanvasElement | null; model: IphoneModel }>) {
  const texture = useMemo(() => artwork ? new THREE.CanvasTexture(artwork) : null, [artwork]);
  useEffect(() => () => texture?.dispose(), [texture]);
  const widthScale = model.width / 71.5;
  const heightScale = model.height / 146.7;
  const cameraZ = 2.72 * heightScale;
  const lensPositions: [number, number][] = model.cameraLayout === 'single' ? [[0, 0]] : model.cameraLayout === 'dual-vertical' ? [[-0.28, 0.25], [-0.28, -0.25]] : model.cameraLayout === 'dual-diagonal' ? [[-0.28, 0.28], [0.28, -0.22]] : [[-0.32, 0.28], [0.32, 0.28], [0, -0.22]];
  return <group rotation={[0.08, -0.22, 0]}>
    <RoundedBox args={[3.9 * widthScale, 0.42 * (model.depth / 7.8), 7.9 * heightScale]} radius={0.38} smoothness={8} castShadow>
      <meshPhysicalMaterial color={texture ? '#dbeafe' : '#111827'} map={texture} roughness={0.34} metalness={0.18} clearcoat={0.35} />
    </RoundedBox>
    <group position={[-0.72 * widthScale, 0.3, cameraZ]} scale={model.cameraScale}>
      <RoundedBox args={[1.15, 0.12, 1.05]} radius={0.18} smoothness={5}><meshStandardMaterial color="#080b12" roughness={0.26} /></RoundedBox>
      {lensPositions.map(([x, z], index) => <mesh key={`${model.id}-lens-${index}`} position={[x, 0.1, z]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.18, 0.18, 0.1, 32]} /><meshPhysicalMaterial color="#1f5ca8" roughness={0.12} metalness={0.35} clearcoat={0.7} emissive="#071b4a" emissiveIntensity={0.35} /></mesh>)}
    </group>
  </group>;
}

function DeskSetupModel({ artwork, dimensions, artworkRevision }: Readonly<{ artwork: HTMLCanvasElement | null; dimensions: MatDimensions; artworkRevision: number }>) {
  return <group scale={0.95}>
    <MatModel artwork={artwork} dimensions={dimensions} artworkRevision={artworkRevision} />
    <mesh position={[0, 2.2, -1.4]} castShadow><boxGeometry args={[5.2, 2.6, 0.16]} /><meshStandardMaterial color="#202838" roughness={0.28} /></mesh>
    <mesh position={[-2.1, 0.38, 0.4]} rotation={[0.12, 0.08, -0.05]} castShadow><boxGeometry args={[1.8, 0.16, 0.72]} /><meshStandardMaterial color="#0d1118" roughness={0.26} /></mesh>
    <mesh position={[2.2, 0.42, 0.35]} castShadow><sphereGeometry args={[0.48, 32, 20]} /><meshStandardMaterial color="#162033" roughness={0.34} /></mesh>
  </group>;
}

function ProductViewport({ kind, mode, artwork, artworkRevision, dimensions, model }: Readonly<{ kind: 'mat' | 'case'; mode: Mode; artwork: HTMLCanvasElement | null; artworkRevision: number; dimensions: MatDimensions; model: IphoneModel }>) {
  return <div className="relative h-full min-h-[420px] overflow-hidden bg-[#eef2f8]">
    <Canvas camera={{ position: kind === 'mat' ? [0, 5.5, 8.8] : [0, 18, -5], fov: kind === 'mat' ? 36 : 34, zoom: kind === 'mat' ? 1 : 0.75 }} dpr={[1, 1.5]} shadows gl={{ antialias: true, alpha: false }}>
      <color attach="background" args={['#eef2f8']} />
      <ambientLight intensity={1.7} color="#ffffff" />
      <directionalLight position={[-4, 7, 5]} intensity={4} color="#ffffff" castShadow />
      <directionalLight position={[4, 2, -3]} intensity={1.3} color="#b8c9ff" />
      <CameraFraming kind={kind} />
      {mode === 'desk' ? <DeskSetupModel artwork={artwork} dimensions={dimensions} artworkRevision={artworkRevision} /> : kind === 'mat' ? <MatModel artwork={artwork} dimensions={dimensions} artworkRevision={artworkRevision} /> : <CaseModel artwork={artwork} model={model} />}
      <OrbitControls target={[0, 0, 0]} enablePan={false} minDistance={3.6} maxDistance={30} />
    </Canvas>
    <span className="pointer-events-none absolute bottom-4 left-4 rounded-full bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-600">Kéo để xoay · cuộn để zoom</span>
  </div>;
}

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Không đọc được artwork.')); reader.onerror = () => reject(reader.error ?? new Error('Không đọc được artwork.')); reader.readAsDataURL(file); });
}

export function ProductCustomizer({ product }: Readonly<{ product: PublicProduct }>) {
  const kind = productKind(product);
  const [browserCanMeasure, setBrowserCanMeasure] = useState(false);
  const [mode, setMode] = useState<Mode>('3d');
  const defaultArtwork = product.media.find((media) => media.isPrimary)?.url ?? product.media[0]?.url ?? null;
  const [design, setDesign] = useState<Design>({ ...initialDesign, source: defaultArtwork });
  const [history, setHistory] = useState<Design[]>([]);
  const [future, setFuture] = useState<Design[]>([]);
  const [surface, setSurface] = useState<HTMLCanvasElement | null>(null);
  const [artworkRevision, setArtworkRevision] = useState(0);
  const [selectedModelId, setSelectedModelId] = useState('iphone-15-pro-max');
  const [modelQuery, setModelQuery] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState<'idle' | 'adding' | 'success' | 'error'>('idle');
  const defaultDimensions = { length: metadataNumber(product, ['length', 'chieu-dai', 'dai'], 900), width: metadataNumber(product, ['width', 'chieu-rong', 'rong'], 400), thickness: metadataNumber(product, ['thickness', 'do-day', 'day'], 4) };
  const [dimensions, setDimensions] = useState(defaultDimensions);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setBrowserCanMeasure('ResizeObserver' in window);
  }, []);
  const commit = useCallback((next: Design) => {
    setHistory((items) => [...items.slice(-19), design]);
    setFuture([]);
    setDesign(next);
  }, [design]);
  const handleSurface = useCallback((canvas: HTMLCanvasElement) => { setSurface(canvas); setArtworkRevision((value) => value + 1); }, []);
  if (!kind || !browserCanMeasure) return null;
  const selectedModel = IPHONE_MODELS.find((model) => model.id === selectedModelId) ?? IPHONE_MODELS[0]!;
  const filteredModels = IPHONE_MODELS.filter((model) => model.name.toLowerCase().includes(modelQuery.toLowerCase()) || model.generation.toLowerCase().includes(modelQuery.toLowerCase()));
  const update = (patch: Partial<Design>) => commit({ ...design, ...patch });
  const reset = () => { setHistory([]); setFuture([]); setDimensions(defaultDimensions); setDesign({ ...initialDesign, source: defaultArtwork }); };
  const undo = () => { const previous = history.at(-1); if (!previous) return; setFuture((items) => [...items, design]); setHistory((items) => items.slice(0, -1)); setDesign(previous); };
  const redo = () => { const next = future.at(-1); if (!next) return; setHistory((items) => [...items, design]); setFuture((items) => items.slice(0, -1)); setDesign(next); };
  const upload = (file: File | undefined) => { if (!file || !file.type.startsWith('image/')) return; void readImageAsDataUrl(file).then((source) => { update({ source }); }).catch(() => setAdded('error')); };
  const selectedVariant = product.variants.find((variant) => variant.isDefault && variant.status === 'ACTIVE') ?? product.variants[0];
  const isMockPreview = product.id.startsWith('dev_');
  const addPreviewToCart = async () => { if (!design.source) return; setAdded('adding'); const item: CommerceItem = { id: `preview-${kind}-${Date.now()}`, name: product.name.replace(/^Development\s*[·—-]\s*/i, '').replace(/^Local Demo\s*[·—-]\s*/i, ''), kind: kind === 'case' ? 'phone-case' : 'desk-mat', image: defaultArtwork ?? '/storefront-assets/customize-desk-mat.png', option: kind === 'case' ? selectedModel.name : `${dimensions.length} × ${dimensions.width} × ${dimensions.thickness} mm`, quantity, unitPrice: Number(selectedVariant?.price ?? 0), customization: `Artwork tùy chỉnh · ${kind === 'case' ? selectedModel.name : 'vùng in theo kích thước đã chọn'}`, isMock: true, design: { ...design, source: null }, ...(kind === 'mat' ? { dimensions } : {}) }; try { await addPreviewCartItem(item, design.source); setAdded('success'); } catch { setAdded('error'); } };

  return <section className="customizer-shell" aria-labelledby="customizer-title">
    <header className="customizer-workspace-header"><Link href="/" className="customizer-brand">deskmat.io</Link><div className="customizer-product-switcher"><Link href={kind === 'case' ? '/customize/desk-mat' : '/customize/phone-case'}>Đổi sản phẩm</Link><strong id="customizer-title">Customize {kind === 'case' ? 'Phone Case' : 'Desk Mat'}</strong></div><Link href="/" className="customizer-close">Đóng <span aria-hidden="true">×</span></Link></header>
    <div className="customizer-toolbar-header"><div><p className="customizer-eyebrow">Thiết kế sản phẩm</p><h1 className="customizer-page-title">Làm sản phẩm của bạn</h1></div><div className="customizer-header-actions"><button type="button" onClick={undo} disabled={!history.length} aria-label="Hoàn tác" className="customizer-icon-button"><Undo2 className="h-4 w-4" /></button><button type="button" onClick={redo} disabled={!future.length} aria-label="Làm lại" className="customizer-icon-button"><Redo2 className="h-4 w-4" /></button><button type="button" onClick={reset} className="customizer-secondary">Đặt lại</button></div></div>
    <div className="customizer-layout">
      <aside className="customizer-panel customizer-panel-left"><div className="customizer-panel-heading"><span>01</span><h2>Tùy chọn sản phẩm</h2></div>{kind === 'case' ? <div className="customizer-model-picker"><label className="customizer-field"><span>Model iPhone</span><div className="customizer-search"><Search className="h-4 w-4" /><input value={modelQuery} onChange={(event) => setModelQuery(event.target.value)} placeholder="Tìm model…" aria-label="Tìm model iPhone" /></div></label><div className="customizer-model-list">{IPHONE_MODEL_GROUPS.map((group) => { const models = filteredModels.filter((model) => model.generation === group); return models.length ? <div key={group}><p className="customizer-model-group">{group}</p>{models.map((model) => <button type="button" key={model.id} onClick={() => setSelectedModelId(model.id)} className={`customizer-model-option ${model.id === selectedModel.id ? 'is-selected' : ''}`}><span><strong>{model.name}</strong><small>{model.width} × {model.height} × {model.depth} mm</small></span>{model.id === selectedModel.id && <Check className="h-4 w-4" />}</button>)}</div> : null; })}</div><p className="mt-3 text-[11px] leading-4 text-muted">{selectedModel.geometryStatus === 'dimension-verified-preview' ? 'Kích thước đã xác minh; phần khoét camera là bản xem trước.' : 'Mẫu xem trước hình ảnh.'}</p></div> : <><div className="customizer-field"><span>Kích thước có sẵn</span><div className="customizer-preset-grid">{([[600, 300], [800, 300], [900, 400], [1200, 600]] as const).map(([length, width]) => <button type="button" key={`${length}-${width}`} className={dimensions.length === length && dimensions.width === width ? 'is-selected' : ''} onClick={() => setDimensions({ ...dimensions, length, width })}>{length} × {width}</button>)}</div></div><div className="customizer-field"><span>Khổ tùy chỉnh</span><div className="grid grid-cols-2 gap-2"><label><small>Chiều dài (mm)</small><input type="number" min="1" value={dimensions.length} onChange={(event) => setDimensions({ ...dimensions, length: Number(event.target.value) || 1 })} aria-label="Chiều dài" /></label><label><small>Chiều rộng (mm)</small><input type="number" min="1" value={dimensions.width} onChange={(event) => setDimensions({ ...dimensions, width: Number(event.target.value) || 1 })} aria-label="Chiều rộng" /></label></div></div><label className="customizer-field"><span>Độ dày (mm)</span><input type="number" min="1" value={dimensions.thickness} onChange={(event) => setDimensions({ ...dimensions, thickness: Number(event.target.value) || 1 })} /></label><p className="customizer-dimension-readout"><Ruler className="h-4 w-4" />{dimensions.length} × {dimensions.width} × {dimensions.thickness} mm</p></>}
        <div className="customizer-panel-heading mt-7"><span>02</span><h2>Artwork</h2></div><button type="button" onClick={() => inputRef.current?.click()} className="customizer-upload"><Upload className="h-5 w-5" /><span><strong>{design.source ? 'Thay ảnh artwork' : 'Tải ảnh lên'}</strong><small>PNG, JPG hoặc WEBP · kéo trực tiếp trên preview</small></span></button><input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Tải ảnh artwork" onChange={(event) => upload(event.target.files?.[0])} />
        <div className="customizer-toolbar"><button type="button" onClick={() => update({ scale: Math.max(0.35, design.scale - 0.1) })} aria-label="Thu nhỏ"><ZoomOut className="h-4 w-4" /></button><span>{Math.round(design.scale * 100)}%</span><button type="button" onClick={() => update({ scale: Math.min(3, design.scale + 0.1) })} aria-label="Phóng to"><ZoomIn className="h-4 w-4" /></button><button type="button" onClick={() => update({ rotation: design.rotation - 15 })} aria-label="Xoay trái"><RotateCcw className="h-4 w-4" /></button><button type="button" onClick={() => update({ flipX: !design.flipX })} aria-label="Lật ngang"><FlipHorizontal2 className="h-4 w-4" /></button><button type="button" onClick={() => update({ flipY: !design.flipY })} aria-label="Lật dọc"><FlipVertical2 className="h-4 w-4" /></button></div>
      </aside>
      <div className="customizer-workspace"><div className="customizer-modebar" role="tablist" aria-label="Chế độ xem"><button type="button" role="tab" aria-selected={mode === '2d'} onClick={() => setMode('2d')}>2D chỉnh ảnh</button><button type="button" role="tab" aria-selected={mode === '3d'} onClick={() => setMode('3d')}>3D sản phẩm</button></div><div className="customizer-preview">{mode === '2d' ? <DesignSurface design={design} aspectRatio={kind === 'mat' ? dimensions.length / dimensions.width : selectedModel.width / selectedModel.height} onSurface={handleSurface} onDrag={(dx, dy) => update({ x: Math.max(-100, Math.min(100, design.x + dx)), y: Math.max(-100, Math.min(100, design.y + dy)) })} /> : <><ProductViewport kind={kind} mode={mode} artwork={surface} artworkRevision={artworkRevision} dimensions={dimensions} model={selectedModel} /><div className="pointer-events-none absolute h-px w-px overflow-hidden opacity-0"><DesignSurface design={design} compact aspectRatio={kind === 'mat' ? dimensions.length / dimensions.width : selectedModel.width / selectedModel.height} onSurface={handleSurface} onDrag={() => undefined} /></div></>}</div><p className="customizer-preview-note">Bản xem trước giúp bạn kiểm tra bố cục. File in chính thức sẽ theo template sản xuất đã xác minh.</p></div>
      <aside className="customizer-panel customizer-panel-right"><div className="customizer-panel-heading"><span>03</span><h2>Đơn hàng</h2></div>{isMockPreview && <span className="customizer-demo-badge">BẢN XEM TRƯỚC UI</span>}<div className="customizer-summary"><p className="customizer-summary-label">Sản phẩm đã chọn</p><p className="customizer-summary-name">{product.name.replace(/^Development\s*[·—-]\s*/i, '').replace(/^Local Demo\s*[·—-]\s*/i, '')}</p><p className="customizer-summary-meta">{kind === 'mat' ? `${dimensions.length} × ${dimensions.width} × ${dimensions.thickness} mm` : selectedModel.name}</p>{selectedVariant?.price && <p className="customizer-price">{formatVnd(selectedVariant.price)}</p>}</div><label className="customizer-field mt-6"><span>Số lượng</span><input type="number" min="1" max="20" value={quantity} aria-label="Số lượng sản phẩm" onChange={(event) => setQuantity(Math.max(1, Number(event.target.value) || 1))} /></label><button type="button" onClick={addPreviewToCart} disabled={!design.source || added === 'adding'} className="customizer-add"><ShoppingBag className="h-4 w-4" />{added === 'adding' ? 'Đang lưu preview…' : added === 'success' ? 'Đã thêm vào giỏ thử' : 'Thêm thiết kế vào giỏ thử'}</button>{!design.source && <p className="mt-3 text-xs text-amber-700">Tải artwork lên để thêm thiết kế vào giỏ thử.</p>}{added === 'error' && <p role="alert" className="mt-3 text-xs text-red-700">Không thể lưu preview cục bộ. Vui lòng thử lại.</p>}{added === 'success' && <p className="mt-3 text-xs text-green-700">Đã lưu thiết kế cục bộ. Bạn có thể xem lại trong giỏ preview.</p>}<div className="customizer-guidance"><p className="font-semibold text-ink">Lưu ý bản xem trước</p><p className="mt-2">DPI, bleed và vùng an toàn sẽ phụ thuộc template sản xuất được xác nhận.</p></div></aside>
    </div>
  </section>;
}
