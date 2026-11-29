import * as opentype from 'opentype.js';
import * as THREE from 'three';
import { EMBEDDED_BOLD_WOFF_B64 } from './embeddedBoldWoff';

let parsedBundledFont: opentype.Font | null = null;
const text3dCache = new Map<string, THREE.BufferGeometry>();

function decodeBase64ToArrayBuffer(b64: string): ArrayBuffer {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes.buffer;
  }
  const buf = Buffer.from(b64, 'base64');
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

function getVectorFont(): opentype.Font {
  if (parsedBundledFont) return parsedBundledFont;
  const ab = decodeBase64ToArrayBuffer(EMBEDDED_BOLD_WOFF_B64);
  parsedBundledFont = opentype.parse(ab);
  return parsedBundledFont;
}

/**
 * Builds Cinema4D / Spline-grade razor-sharp 3D extruded vector typography directly from
 * OpenType mathematical Bezier curves (`M`, `L`, `Q`, `C`, `Z`) — ZERO bitmap rasterization,
 * ZERO pixel staircases, and crisp smooth bevel chamfers on every glyph!
 */
export function getBeveledText3DGeometry(
  rawText: string,
  extrudeDepth = 0.45,
  bevelSize = 0.045
): THREE.BufferGeometry {
  const text = (rawText || 'STUDIO').trim().slice(0, 20) || 'STUDIO';
  const key = `${text}|${extrudeDepth.toFixed(3)}|${bevelSize.toFixed(3)}`;
  const cached = text3dCache.get(key);
  if (cached) return cached;

  const font = getVectorFont();
  const otPath = font.getPath(text, 0, 0, 1.55);
  const shapePath = new THREE.ShapePath();

  for (const cmd of otPath.commands) {
    if (cmd.type === 'M') {
      shapePath.moveTo(cmd.x, -cmd.y);
    } else if (cmd.type === 'L') {
      shapePath.lineTo(cmd.x, -cmd.y);
    } else if (cmd.type === 'Q') {
      shapePath.quadraticCurveTo(cmd.x1, -cmd.y1, cmd.x, -cmd.y);
    } else if (cmd.type === 'C') {
      shapePath.bezierCurveTo(cmd.x1, -cmd.y1, cmd.x2, -cmd.y2, cmd.x, -cmd.y);
    } else if (cmd.type === 'Z' && shapePath.currentPath) {
      shapePath.currentPath.closePath();
    }
  }

  const shapes = shapePath.toShapes();
  const clampedBevel = Math.max(0, Math.min(0.08, bevelSize * 0.35));
  const clampedDepth = Math.max(0.08, Math.min(1.1, extrudeDepth * 0.48));

  const geo =
    shapes.length > 0
      ? new THREE.ExtrudeGeometry(shapes, {
          depth: clampedDepth,
          bevelEnabled: clampedBevel > 0.002,
          bevelThickness: clampedBevel,
          bevelSize: clampedBevel * 0.85,
          bevelSegments: 5,
          curveSegments: 18,
        })
      : new THREE.BoxGeometry(1.4, 0.8, clampedDepth);

  geo.center();
  geo.computeBoundingBox();

  // Auto-normalize wide words so multi-letter strings fit comfortably inside the 3D stage frame
  if (geo.boundingBox) {
    const spanX = geo.boundingBox.max.x - geo.boundingBox.min.x;
    if (spanX > 2.9) {
      const fit = 2.9 / spanX;
      geo.scale(fit, fit, 1);
    }
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  if (text3dCache.size > 48) {
    const oldest = text3dCache.keys().next().value;
    if (oldest) text3dCache.delete(oldest);
  }
  text3dCache.set(key, geo);
  return geo;
}
