import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { importProjectJson } from '../export/projectJson';

const PUBLIC = path.resolve(__dirname, '../../public');
const read = (rel: string) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');

describe('LLM knowledge pack (public/)', () => {
  it('ships llms.txt, llms-full.txt, robots, sitemap and every linked doc', () => {
    const llms = read('llms.txt');
    expect(llms).toContain('# M2M Studio');
    for (const file of [
      'llms-full.txt',
      'robots.txt',
      'sitemap.xml',
      'docs/m2m-overview.txt',
      'docs/m2m-capability-map.txt',
      'docs/m2m-project-json-spec.txt',
      'docs/m2m-design-rules.txt',
      'docs/m2m-prompt-recipes.txt',
      'docs/m2m-import-guide.txt',
      'docs/m2m-overview.md',
      'docs/m2m-capability-map.md',
      'docs/m2m-project-json-spec.md',
      'docs/m2m-design-rules.md',
      'docs/m2m-prompt-recipes.md',
      'docs/m2m-import-guide.md',
      'docs/m2m-sample-project.txt',
    ]) {
      expect(fs.existsSync(path.join(PUBLIC, file)), file).toBe(true);
    }
    expect(read('robots.txt')).toContain('Sitemap: https://m2m-studios.vercel.app/sitemap.xml');
    expect(read('sitemap.xml')).toContain('https://m2m-studios.vercel.app/llms.txt');
  });

  it('uses .txt links first for AI sources while retaining .md mirrors', () => {
    const bases = [
      'm2m-overview',
      'm2m-capability-map',
      'm2m-project-json-spec',
      'm2m-design-rules',
      'm2m-prompt-recipes',
      'm2m-import-guide',
    ];
    const llms = read('llms.txt');
    const landing = read('guide.html');
    const sitemap = read('sitemap.xml');
    const guideText = bases.map((base) => read(`docs/${base}.txt`)).join('\n');

    for (const base of bases) {
      expect(llms).toContain(`https://m2m-studios.vercel.app/docs/${base}.txt`);
      expect(llms).not.toContain(`https://m2m-studios.vercel.app/docs/${base}.md`);
      expect(landing).toContain(`href=\"/docs/${base}.txt\"`);
      expect(landing).not.toContain(`href=\"/docs/${base}.md\"`);
      expect(sitemap).toContain(`https://m2m-studios.vercel.app/docs/${base}.txt`);
      expect(fs.existsSync(path.join(PUBLIC, `docs/${base}.md`)), `${base}.md mirror`).toBe(true);
    }
    expect(guideText).not.toMatch(/m2m-[a-z0-9-]+\.md/);
    expect(landing).toContain('not an AI source');
  });

  it('ships fetch-hardened twins: core guide, split parts, .txt and .html twins', () => {
    const core = read('docs/m2m-core-guide.txt');
    expect(core.length).toBeLessThan(12000); // fits fetchers that rejected the 15k spec
    for (const needle of ['MotionDoc', 'CountdownTimer', 'voiceoverLine', 'groupId', 'SELF-CHECK']) {
      expect(core).toContain(needle);
    }
    for (const file of ['llms-part-1.txt', 'llms-part-2.txt', 'guide.html']) {
      expect(fs.existsSync(path.join(PUBLIC, file)), file).toBe(true);
    }
    expect(read('llms-part-1.txt')).toContain('PROJECT JSON SPECIFICATION');
    expect(read('llms-part-2.txt')).toContain(read('docs/m2m-sample-project.txt').trim());
    for (const base of ['m2m-overview', 'm2m-project-json-spec', 'm2m-design-rules', 'm2m-prompt-recipes', 'm2m-import-guide', 'm2m-capability-map', 'm2m-core-guide']) {
      expect(fs.existsSync(path.join(PUBLIC, `docs/${base}.txt`)), `${base}.txt`).toBe(true);
      const html = read(`docs/${base}.html`);
      expect(html).toContain('M2M Studio');
      expect(html.length).toBeGreaterThan(800);
    }
    expect(read('guide.html')).toContain('/llms.txt');
    expect(read('llms.txt')).toContain('m2m-core-guide.txt');
  });

  it('stamps a Guide version everywhere and publishes a verifiable manifest', async () => {
    const { createHash } = await import('node:crypto');
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')) as { version: string };
    const [maj, min, pat] = pkg.version.split('.').map(Number);
    const tag = `v${maj}.${String(min).padStart(2, '0')}.${String(pat).padStart(2, '0')}`;
    const manifest = JSON.parse(read('version.json')) as {
      guideVersion: string;
      appVersion: string;
      files: Array<{ path: string; bytes: number; sha256: string }>;
    };
    expect(manifest.guideVersion).toBe(tag);
    expect(manifest.appVersion).toBe(pkg.version);
    expect(manifest.files.length).toBeGreaterThanOrEqual(20);
    for (const entry of manifest.files) {
      const buf = fs.readFileSync(path.join(PUBLIC, entry.path));
      expect(buf.length, entry.path).toBe(entry.bytes);
      expect(createHash('sha256').update(buf).digest('hex').slice(0, 16), entry.path).toBe(entry.sha256);
    }
    // Every AI-facing entry point carries the stamp an AI can quote back.
    expect(read('llms.txt')).toContain(`Guide version: ${tag}`);
    const core = read('docs/m2m-core-guide.txt');
    expect(core).toContain(`Guide version: ${tag}`);
    // Unmissable even in stale/partial copies: title line + END footer carry it.
    expect(core.split('\n')[0]).toContain(`Guide ${tag}`);
    expect(core).toContain('END OF CORE GUIDE');
    expect(read('docs/m2m-project-json-spec.md')).toContain(tag);
    expect(read('llms-full.txt')).toContain(tag);
  });

  it('llms-full.txt contains the spec, the design rules and the sample verbatim', () => {
    const full = read('llms-full.txt');
    expect(full).toContain('Project JSON Specification');
    expect(full).toContain('Design Rules for AI Authors');
    expect(full).toContain('CountdownTimer');
    expect(full).toContain(read('docs/m2m-sample-project.txt').trim());
  });

  it('The sample project imports through the exact owner path', () => {
    const record = importProjectJson(read('docs/m2m-sample-project.txt'));
    expect(record.doc.beats.length).toBeGreaterThanOrEqual(4);
    const layerCount = record.doc.beats.reduce((n, b) => n + b.layers.length, 0);
    expect(layerCount).toBeGreaterThanOrEqual(12);
  });

  it('The sample demonstrates the shipped quality gates', () => {
    const doc = importProjectJson(read('docs/m2m-sample-project.txt')).doc;
    // Camera variety: no move on more than half the beats, no static blanket.
    const moves = doc.beats.map((b) => b.camera.move);
    const counts = new Map<string, number>();
    for (const m of moves) counts.set(m, (counts.get(m) ?? 0) + 1);
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(Math.ceil(moves.length / 2));
    // A counting formatted metric and a real countdown widget exist.
    const layers = doc.beats.flatMap((b) => b.layers);
    expect(layers.some((l) => l.kind === 'metric' && l.metricValue === '$100,000+' && l.countUp)).toBe(true);
    expect(layers.some((l) => l.kind === 'widget' && l.widgetKind === 'CountdownTimer')).toBe(true);
    // Grouped pill components: background and label share groupId and centre.
    const groups = new Map<string, typeof layers>();
    for (const l of layers) {
      if (!l.groupId) continue;
      groups.set(l.groupId, [...(groups.get(l.groupId) ?? []), l]);
    }
    const pill = [...groups.values()].find((g) => g.length >= 2 && g.some((l) => l.kind === 'text'));
    expect(pill).toBeTruthy();
    if (pill) {
      const label = pill.find((l) => l.kind === 'text')!;
      const bg = pill.find((l) => l.id !== label.id)!;
      expect(label.x).toBe(bg.x);
      expect(label.y).toBe(bg.y);
      expect(label.z).toBeGreaterThan(bg.z);
    }
    // Narration is spoken words only: no production-note markers anywhere.
    for (const beat of doc.beats) {
      expect(beat.voiceoverLine).not.toMatch(/music only|on-screen text/i);
    }
  });
});
