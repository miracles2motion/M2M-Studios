import { vi } from 'vitest';
// v0.14.0 (G1): heavy QA modules (vector ink measurement, Asset3D lints,
// taste-skill registry) register by side effect so lintMotionDoc in tests is
// byte-for-byte the pre-split behaviour (skill + asset checks included).
import '../vector/vectorBounds';
import '../ops/assetLints';
import { registerSkillQaCheckers } from '../ops/lintMotionDoc';
import * as tasteSkillsRegistry from '../marketplace/tasteSkillsRegistry';
registerSkillQaCheckers(tasteSkillsRegistry);

// v0.14.0: StudioEditor binds these at studio boot; tests must bind them here
// so guarded store actions (vector commands, QA repair, taste skills, creative
// brief) behave exactly like the studio instead of silently no-op'ing.
import { bindApplyVectorCommand, bindCreativeBriefDraft, bindRepairMotionDoc, bindTasteSkillRegistry } from '../store/studioStore';
import { applyVectorCommand } from '../vector/vectorCommands';
import { repairMotionDoc } from '../ops/autoRepair';
import { draftCreativeBrief } from '../ai/creativeBrief';
bindApplyVectorCommand(applyVectorCommand);
bindRepairMotionDoc(repairMotionDoc);
bindCreativeBriefDraft(draftCreativeBrief);
bindTasteSkillRegistry({
  getSkillById: tasteSkillsRegistry.getSkillById,
  applySkillBeatDefaults: tasteSkillsRegistry.applySkillBeatDefaults,
});

// Geometry runs headlessly; real rasterization and pointer capture are covered in Chromium.
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
