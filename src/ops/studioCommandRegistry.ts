import type { MotionDoc } from '../types/motionDoc';

export type CommandCategory =
  | 'document'
  | 'beat'
  | 'layer'
  | 'layout'
  | 'vector'
  | 'component'
  | 'skill'
  | 'qa'
  | 'view';

export interface StudioCommandArgs {
  targetIds?: string[];
  options?: Record<string, any>;
}

export interface StudioCommandResult {
  doc: MotionDoc;
  summary: string;
  telemetry?: Record<string, unknown>;
  notes?: string[];
}

export interface StudioCommandSpec {
  id: string;
  title: string;
  description: string;
  category: CommandCategory;
  keywords?: string[];
  aiCallable: boolean;
  execute: (doc: MotionDoc, args: StudioCommandArgs) => StudioCommandResult;
}

export interface StudioCommandFilter {
  category?: CommandCategory;
  aiCallableOnly?: boolean;
}

export class StudioCommandRegistry {
  private readonly commands = new Map<string, StudioCommandSpec>();

  register(spec: StudioCommandSpec): void {
    const id = spec.id.trim();
    if (!id) {
      throw new Error('StudioCommandSpec requires a non-empty id.');
    }
    this.commands.set(id, { ...spec, id });
  }

  get(id: string): StudioCommandSpec | undefined {
    return this.commands.get(id);
  }

  list(filter?: StudioCommandFilter): StudioCommandSpec[] {
    const results: StudioCommandSpec[] = [];
    for (const spec of this.commands.values()) {
      if (filter?.category && spec.category !== filter.category) continue;
      if (filter?.aiCallableOnly && !spec.aiCallable) continue;
      results.push(spec);
    }
    return results;
  }

  search(query: string): StudioCommandSpec[] {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return this.list();

    const tokens = normalized.split(/\s+/).filter(Boolean);
    const scored: Array<{ spec: StudioCommandSpec; score: number }> = [];

    for (const spec of this.commands.values()) {
      const idLower = spec.id.toLowerCase();
      const titleLower = spec.title.toLowerCase();
      const descLower = spec.description.toLowerCase();
      const keywordsLower = (spec.keywords ?? []).map((k) => k.toLowerCase());
      const haystack = [idLower, titleLower, descLower, ...keywordsLower].join(' ');

      let allMatch = true;
      let score = 0;

      for (const token of tokens) {
        if (!haystack.includes(token)) {
          allMatch = false;
          break;
        }
        if (idLower === token) score += 100;
        else if (idLower.startsWith(token)) score += 60;
        else if (idLower.includes(token)) score += 40;

        if (titleLower.startsWith(token)) score += 50;
        else if (titleLower.includes(token)) score += 30;

        if (keywordsLower.some((k) => k === token)) score += 35;
        else if (keywordsLower.some((k) => k.includes(token))) score += 20;

        if (descLower.includes(token)) score += 10;
      }

      if (allMatch) {
        scored.push({ spec, score });
      }
    }

    scored.sort((a, b) => b.score - a.score || a.spec.id.localeCompare(b.spec.id));
    return scored.map((entry) => entry.spec);
  }

  dispatch(id: string, doc: MotionDoc, args: StudioCommandArgs = {}): StudioCommandResult {
    const spec = this.commands.get(id);
    if (!spec) {
      throw new Error(`Unknown studio command: "${id}".`);
    }
    return spec.execute(doc, {
      targetIds: args.targetIds ?? [],
      options: args.options ?? {},
    });
  }

  formatAiToolIndex(): string {
    const aiCommands = this.list({ aiCallableOnly: true }).sort((a, b) =>
      a.category === b.category ? a.id.localeCompare(b.id) : a.category.localeCompare(b.category)
    );
    if (aiCommands.length === 0) return '';
    return aiCommands
      .map((cmd) => `- ${cmd.id} [${cmd.category}]: ${cmd.description}`)
      .join('\n');
  }
}

export const studioCommandRegistry = new StudioCommandRegistry();
