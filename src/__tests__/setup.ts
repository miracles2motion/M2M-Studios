import { vi } from 'vitest';

// Geometry runs headlessly; real rasterization and pointer capture are covered in Chromium.
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
