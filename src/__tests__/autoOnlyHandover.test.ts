import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Auto-only + Handover + responsive shell guards (source style, repo precedent).
 * Behavior-level units for handover/clone receipts live in
 * planHandoverFoundation.test.ts; these pin the UI/mechanism wiring.
 */

const rail = () => readFileSync('src/rail/AgentRailPanel.tsx', 'utf-8');
const store = () => readFileSync('src/store/studioStore.ts', 'utf-8');
const css = () => readFileSync('src/design/shell.css', 'utf-8');

describe('Auto-only removal', () => {
  it('no Manual/Auto toggle, mode state, or say-continue copy remains in production', () => {
    const src = rail();
    for (const gone of ['switchBuildMode', 'setBuildMode', 'planInputMode', 'planRetryBeat', 'isContinueRequest', 'say "continue"', 'Say "continue"']) {
      expect(src, `rail still contains ${gone}`).not.toContain(gone);
    }
    expect(store()).not.toContain('setBuildMode:');
    expect(readFileSync('src/ai/continuity.ts', 'utf-8')).not.toContain('isContinueRequest');
    expect(readFileSync('src/rail/planComposer.ts', 'utf-8')).not.toContain('say "continue"');
  });

  it('buildMode survives only as a deprecated schema field', () => {
    const types = readFileSync('src/types/motionDoc.ts', 'utf-8');
    expect(types).toContain('@deprecated Manual/Auto retired');
    expect(readFileSync('src/export/projectJson.ts', 'utf-8')).not.toContain('buildMode');
    expect(readFileSync('src/persist/db.ts', 'utf-8')).not.toContain('buildModeSchema');
  });

  it('plan helpers take no mode parameter', () => {
    const impl = readFileSync('src/ai/implementationPlan.ts', 'utf-8');
    expect(impl).not.toContain("'manual' | 'auto'");
    expect(impl).toContain('advancePlanAfterCommit(plan: ImplementationPlan, n: number, beatId: string | undefined)');
    expect(impl).toContain('reconcilePlanWithDoc(plan: ImplementationPlan, doc: MotionDoc, changedLayerIds?');
  });
});

describe('Handover gating', () => {
  it('the Handover button is the only driver starter from Plan; chat wording never builds', () => {
    const src = rail();
    const drawer = readFileSync('src/rail/AgreementsDrawer.tsx', 'utf-8');
    expect(drawer).toContain('onHandover');
    expect(drawer).toContain('Handover to Build');
    expect(src).not.toContain('m2m-agent-plan"');
    expect(src).toContain('Re-handover');
    expect(src).toContain('handOverPlan(plan, {');
    expect(src).toContain("setProjectStudioMode('build', { requestUi: true })");
    expect(src).toContain('advanceAfterHandover(handed)');
    expect(src).toContain('that is the only building trigger');
    // No approve-to-build path remains.
    expect(src).not.toContain('approvePlan');
    expect(src).not.toContain('Approve &');
  });

  it('persist-only mode saves do not raise a UI request; explicit initiators do', () => {
    const src = store();
    expect(src).toContain('opts?.requestUi ? { activeProject: updated, studioModeRequest: mode } : { activeProject: updated }');
    expect(rail()).toContain("setProjectStudioMode('plan', { requestUi: true })");
  });

  it('agent-initiated stops return to Plan; pause never switches mode', () => {
    const src = rail();
    expect(src).toContain('sharedGenerationRef');
    expect(src).toContain('preserveGenerationOnUnmountForProject = project.id');
    expect(src).toContain("state().setProjectStudioMode('plan', { requestUi: true })");
    const pauseAt = src.indexOf('const consumePauseAtBoundary');
    const pauseSeg = src.slice(pauseAt, pauseAt + 700);
    expect(pauseSeg).not.toContain('setProjectStudioMode');
    expect(pauseSeg).toContain("withPlanStatus(livePlan, 'paused')");
  });
});

describe('Responsive shell (narrow widths)', () => {
  it('Build bottom bar wraps to nav/controls + scrollable chips at <=720px with 40px targets', () => {
    const sheet = css();
    expect(sheet).toContain('.m2m-build-bottombar');
    expect(sheet).toContain('.m2m-build-chips { order: 3; flex-basis: 100%; }');
    expect(sheet).toContain('min-height: 40px');
    expect(sheet).toContain('overflow-x: auto');
  });

  it('composer keeps + fixed, provider pill ellipsizes, send fixed; greeting clamps; status wraps to 2 lines', () => {
    const sheet = css();
    expect(sheet).toContain('.m2m-provider-pill-text { overflow: hidden; text-overflow: ellipsis;');
    expect(sheet).toContain('.m2m-composer-plus, .m2m-composer-send { flex-shrink: 0; }');
    expect(sheet).toContain('font-size: clamp(17px, 5.2vw, 22px)');
    expect(sheet).toContain('-webkit-line-clamp: 2');
    expect(sheet).toContain('@media (max-width: 480px)');
    const src = rail();
    expect(src).toContain('m2m-provider-pill');
    expect(src).toContain('m2m-composer-send');
  });

  it('top bar wraps without hiding mode tabs', () => {
    const sheet = css();
    expect(sheet).toContain('.m2m-shell-topbar { justify-content: space-between; gap: 8px; flex-wrap: wrap;');
    expect(readFileSync('src/shell/StudioEditor.tsx', 'utf-8')).toContain('m2m-shell-topbar');
  });

  it('single centered column wraps feed + greeting + composer (same wrapper, aligned edges)', () => {
    const src = rail();
    expect(src).toContain('m2m-plan-column');
    const columnAt = src.indexOf('m2m-plan-column');
    const feedAt = src.indexOf('m2m-agent-feed', columnAt);
    const greetingAt = src.indexOf('m2m-hero-greeting', columnAt);
    const cardAt = src.indexOf('plan-status-card', columnAt);
    const formAt = src.indexOf('m2m-composer', columnAt);
    expect(feedAt).toBeGreaterThan(columnAt);
    expect(greetingAt).toBeGreaterThan(feedAt);
    expect(cardAt).toBe(-1);
    expect(formAt).toBeGreaterThan(greetingAt);
    const sheet = css();
    expect(sheet).toContain('.m2m-plan-studio .m2m-plan-column { width: min(720px, 100%); margin-inline: auto; padding-inline: 12px; }');
    expect(sheet).toContain('.m2m-plan-studio .m2m-plan-column .m2m-agent-feed { width: 100%; max-width: none; margin: 0; padding-inline: 0;');
    expect(sheet).toContain('.m2m-plan-studio .m2m-plan-column .m2m-agent-input { width: 100%; min-width: 0; align-self: stretch;');
    expect(sheet).not.toContain('.m2m-plan-studio .m2m-plan-column { width: 100%; max-width: 720px;');
    // Footer row stays overflow-free at 360px: + and send fixed, pill flexes with ellipsis.
    expect(sheet).toContain('.m2m-composer-plus, .m2m-composer-send { flex-shrink: 0; }');
    expect(sheet).toContain('.m2m-provider-pill { display: inline-flex; align-items: center; gap: 5px; flex: 1 1 auto; min-width: 0;');
    expect(src).toContain('shortModelLabel(byok.model, discovered?.label)');
  });

  it('header: left group never clipped, subtitle ellipsis + hidden below 1100px, tabs fixed', () => {
    const sheet = css();
    expect(sheet).toContain('.m2m-shell-topbar-main > .m2m-btn, .m2m-shell-topbar-main > img, .m2m-shell-topbar-main > svg { flex: none; }');
    expect(sheet).toContain('.m2m-shell-topbar .m2m-topbar-hint { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }');
    expect(sheet).toContain('@media (max-width: 1100px)');
    expect(sheet).toContain('.m2m-shell-topbar .m2m-topbar-hint { display: none; }');
    expect(sheet).toContain('.m2m-shell-topbar .m2m-mode-switch { flex: none; }');
  });

  it('Plan shell never page-scrolls; only the feed scrolls; microcopy is a sibling row below the form', () => {
    const sheet = css();
    expect(sheet).toContain('.m2m-plan-studio { height: 100vh; height: 100dvh; overflow: hidden; }');
    expect(sheet).toContain('.m2m-plan-studio .m2m-agent-feed { flex: 1; min-height: 0; overflow-y: auto; }');
    expect(sheet).toContain('.m2m-plan-studio .m2m-composer { display: flex; flex-direction: column; align-items: stretch; width: 100%;');
    const src = rail();
    const dockEnd = src.indexOf('m2m-composer-micro');
    expect(dockEnd).toBeGreaterThan(-1);
    expect(src).toContain('M2 Director can make mistakes — review the agreements before handover.');
    // Microcopy lives inside the form AFTER the dock, as a full-width row.
    expect(src.indexOf('m2m-composer-micro')).toBeGreaterThan(src.indexOf('m2m-composer-dock'));
  });

  it('Agreements drawer: scrim, token inputs, brand-subtle selected segment, sticky footer', () => {
    const sheet = css();
    expect(sheet).toContain('.m2m-agreements-scrim { position: fixed; inset: 0; z-index: 90; background: rgba(0, 0, 0, 0.5); }');
    expect(sheet).not.toContain('#e8744f');
    expect(sheet).not.toContain('Georgia');
    expect(sheet).toContain(".m2m-agreements-drawer .m2m-plan-setup-aspects .m2m-btn-primary { background: var(--m2m-brand-subtle);");
    expect(sheet).toContain('.m2m-agreements-handover:disabled { background: var(--m2m-elevated); color: var(--m2m-text-tertiary);');
    expect(sheet).toContain('.m2m-agreements-drawer { position: fixed; top: 0; right: 0; z-index: 95; width: min(400px, 94vw);');
    expect(sheet).toContain('.m2m-agreements-body { flex: 1; min-height: 0; overflow-y: auto;');
    expect(sheet).toContain('.m2m-agreements-footer { position: sticky; bottom: 0; }');
    expect(sheet).toContain('.m2m-agreements-colour-name');
    const drawer = readFileSync('src/rail/AgreementsDrawer.tsx', 'utf-8');
    expect(drawer).toContain('m2m-agreements-scrim');
    expect(drawer).toContain("name=\"Accent\"");
    expect(drawer).toContain("name=\"Secondary\"");
    // Single Title row: no stacked section-label + field-label pair for the title input.
    expect(drawer).not.toContain('<label className="m2m-label">Title</label>');
    const src = rail();
    expect(src).toContain('m2m-agreements-btn');
    expect(src).toContain('AgreementsDrawer');
    expect(src).toContain("appendRailMessage('agent', 'Open Agreements to review everything, then press Handover to Build.')");
  });

  it('skill picker is mounted in the Plan branch (drawer Change + composer menu converge on it)', () => {
    const shell = readFileSync('src/shell/StudioEditor.tsx', 'utf-8');
    const planBranch = shell.slice(shell.indexOf('m2m-plan-studio'), shell.indexOf('m2m-build-studio'));
    expect(planBranch).toContain('InEditorSkillPicker');
    expect(planBranch).toContain('skillPickerOpen');
    // One opener: the global event listener flips the same state the Plan mount renders.
    expect(shell).toContain("window.addEventListener('m2m:open-skill-picker', openPicker)");
    const drawer = readFileSync('src/rail/AgreementsDrawer.tsx', 'utf-8');
    expect(drawer).toContain("window.dispatchEvent(new Event('m2m:open-skill-picker'))");
    expect(drawer).toContain('BrandSetupModal');
    // Apply path is the picker's own Editor handler (mutateDoc + applyTasteSkillToDoc).
    const picker = readFileSync('src/marketplace/InEditorSkillPicker.tsx', 'utf-8');
    expect(picker).toContain('applyTasteSkillToDoc');
    expect(picker).toContain('zIndex: 990');
    expect(picker).toContain('SkillDetailSheet');
  });

  it('M2 design-system visual language: BrandLogo hero, token composer/status, slash + always-visible send', () => {
    const src = rail();
    expect(src).toContain('m2m-hero-greeting');
    expect(src).toContain("import { BrandLogo } from '../shell/LlmGuideModal';");
    expect(src).toContain('<BrandLogo alt="M2"');
    expect(src).toContain('m2m-hero-logo');
    expect(src).not.toContain('m2m-hero-asterisk');
    expect(src).not.toContain('#e8744f');
    expect(src).toContain('placeholder="Write a message…"');
    expect(src).not.toContain('Type / for ' + 'skills');
    expect(src).toContain('isHandoverIntent(text)');
    expect(src).toContain('<button type="submit" className="m2m-btn m2m-composer-send"');
    const sheet = css();
    expect(sheet).toContain('.m2m-plan-column { display: flex; flex-direction: column; align-items: stretch;');
    expect(sheet).toContain('.m2m-plan-studio .m2m-plan-column .m2m-agent-input { width: 100%; min-width: 0; align-self: stretch;');
    expect(sheet).toContain('.m2m-plan-studio .m2m-composer-send:disabled { opacity: 0.45; }');
    expect(sheet).not.toContain('Georgia');
    expect(sheet).not.toContain('#e8744f');
    expect(sheet).not.toContain('#8a8a8a');
    expect(sheet).toContain('padding-top: clamp(56px, 16vh, 140px)');
    expect(sheet).toContain('font-family: var(--m2m-font-ui);');
    expect(sheet).toContain('.m2m-plan-studio .m2m-composer-dock { border-radius: 20px; background: var(--m2m-elevated); border: 1px solid var(--m2m-border-default);');
    expect(sheet).toContain('.m2m-plan-studio .m2m-composer-dock:focus-within { border-color: var(--m2m-border-accent); }');
    expect(sheet).toContain('.m2m-plan-studio .m2m-composer-textarea::placeholder { color: var(--m2m-text-tertiary); }');
    expect(sheet).not.toContain('.m2m-plan-status-card');
    expect(sheet).toContain('.m2m-plan-studio .m2m-composer-plus { background: transparent; border: 0;');
    expect(sheet).toContain('.m2m-plan-studio .m2m-composer-send:not(:disabled) { background: var(--m2m-brand); color: var(--m2m-text-on-brand); }');
  });
});
