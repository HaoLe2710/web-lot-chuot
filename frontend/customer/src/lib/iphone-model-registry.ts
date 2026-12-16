export type CameraLayout = 'single' | 'dual-vertical' | 'dual-diagonal' | 'triple-square' | 'triple-diagonal';

export type IphoneModel = {
  id: string;
  name: string;
  generation: string;
  width: number;
  height: number;
  depth: number;
  cornerRadius: number;
  cameraLayout: CameraLayout;
  cameraCount: number;
  cameraScale: number;
  geometryStatus: 'dimension-verified-preview' | 'visual-preview-only';
};

// Dimensions are device dimensions in millimetres. Case cutouts remain visual
// previews until a production case template is supplied by the catalog.
export const IPHONE_MODELS: IphoneModel[] = [
  { id: 'iphone-se-3', name: 'iPhone SE (3rd generation)', generation: 'SE', width: 67.3, height: 138.4, depth: 7.3, cornerRadius: 9, cameraLayout: 'single', cameraCount: 1, cameraScale: 0.9, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-x', name: 'iPhone X', generation: 'X', width: 70.9, height: 143.6, depth: 7.7, cornerRadius: 10, cameraLayout: 'dual-vertical', cameraCount: 2, cameraScale: 1, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-xs-max', name: 'iPhone XS Max', generation: 'X', width: 77.4, height: 157.5, depth: 7.7, cornerRadius: 11, cameraLayout: 'dual-vertical', cameraCount: 2, cameraScale: 1.08, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-xr', name: 'iPhone XR', generation: 'X', width: 75.7, height: 150.9, depth: 8.3, cornerRadius: 12, cameraLayout: 'single', cameraCount: 1, cameraScale: 1.05, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-11', name: 'iPhone 11', generation: '11', width: 75.7, height: 150.9, depth: 8.3, cornerRadius: 12, cameraLayout: 'dual-diagonal', cameraCount: 2, cameraScale: 1.08, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-11-pro', name: 'iPhone 11 Pro', generation: '11 Pro', width: 71.4, height: 144, depth: 8.1, cornerRadius: 11, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 0.96, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-11-pro-max', name: 'iPhone 11 Pro Max', generation: '11 Pro', width: 77.8, height: 158, depth: 8.1, cornerRadius: 12, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 1.08, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-12-mini', name: 'iPhone 12 mini', generation: '12', width: 64.2, height: 131.5, depth: 7.4, cornerRadius: 9, cameraLayout: 'dual-diagonal', cameraCount: 2, cameraScale: 0.86, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-12', name: 'iPhone 12', generation: '12', width: 71.5, height: 146.7, depth: 7.4, cornerRadius: 10, cameraLayout: 'dual-diagonal', cameraCount: 2, cameraScale: 0.98, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-12-pro-max', name: 'iPhone 12 Pro Max', generation: '12 Pro', width: 78.1, height: 160.8, depth: 7.4, cornerRadius: 12, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 1.1, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-13-mini', name: 'iPhone 13 mini', generation: '13', width: 64.2, height: 131.5, depth: 7.65, cornerRadius: 9, cameraLayout: 'dual-diagonal', cameraCount: 2, cameraScale: 0.86, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-13', name: 'iPhone 13', generation: '13', width: 71.5, height: 146.7, depth: 7.65, cornerRadius: 10, cameraLayout: 'dual-diagonal', cameraCount: 2, cameraScale: 0.98, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-13-pro-max', name: 'iPhone 13 Pro Max', generation: '13 Pro', width: 78.1, height: 160.8, depth: 7.65, cornerRadius: 12, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 1.1, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-14', name: 'iPhone 14', generation: '14', width: 71.5, height: 146.7, depth: 7.8, cornerRadius: 10, cameraLayout: 'dual-diagonal', cameraCount: 2, cameraScale: 0.98, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-14-pro', name: 'iPhone 14 Pro', generation: '14 Pro', width: 71.5, height: 147.5, depth: 7.85, cornerRadius: 10, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 1, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-14-pro-max', name: 'iPhone 14 Pro Max', generation: '14 Pro', width: 77.6, height: 160.7, depth: 7.85, cornerRadius: 12, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 1.1, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-15', name: 'iPhone 15', generation: '15', width: 71.6, height: 147.6, depth: 7.8, cornerRadius: 10, cameraLayout: 'dual-diagonal', cameraCount: 2, cameraScale: 0.98, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-15-pro', name: 'iPhone 15 Pro', generation: '15 Pro', width: 70.6, height: 146.6, depth: 8.25, cornerRadius: 10, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 0.98, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-15-pro-max', name: 'iPhone 15 Pro Max', generation: '15 Pro', width: 76.7, height: 159.9, depth: 8.25, cornerRadius: 12, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 1.08, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-16', name: 'iPhone 16', generation: '16', width: 71.6, height: 147.6, depth: 7.8, cornerRadius: 10, cameraLayout: 'dual-vertical', cameraCount: 2, cameraScale: 1, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-16-pro', name: 'iPhone 16 Pro', generation: '16 Pro', width: 71.5, height: 149.6, depth: 8.25, cornerRadius: 10, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 1, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-16-pro-max', name: 'iPhone 16 Pro Max', generation: '16 Pro', width: 77.6, height: 163, depth: 8.25, cornerRadius: 12, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 1.1, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-17', name: 'iPhone 17', generation: '17', width: 71.5, height: 149.6, depth: 7.95, cornerRadius: 10, cameraLayout: 'dual-vertical', cameraCount: 2, cameraScale: 1, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-17-pro', name: 'iPhone 17 Pro', generation: '17 Pro', width: 71.9, height: 150, depth: 8.75, cornerRadius: 10, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 1.02, geometryStatus: 'dimension-verified-preview' },
  { id: 'iphone-17-pro-max', name: 'iPhone 17 Pro Max', generation: '17 Pro', width: 78, height: 163.4, depth: 8.75, cornerRadius: 12, cameraLayout: 'triple-square', cameraCount: 3, cameraScale: 1.12, geometryStatus: 'dimension-verified-preview' },
];

export const IPHONE_MODEL_GROUPS = [...new Set(IPHONE_MODELS.map((model) => model.generation))];
