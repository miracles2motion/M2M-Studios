import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readProviderModelMetadata } from '../ai/modelCapabilities.js';
import { discoverProviderModels } from '../ai/discoverModels';
import {
  clearEndpointTextOnly,
  clearProviderVisionRejections,
  cloneVisionGateMessage,
  enrichDiscoveredModel,
  markEndpointTextOnly,
  MODEL_CATALOG_VERSION,
  normalizeVisionPreference,
  resolveModelVision,
  restoreDiscoveredModelCatalog,
} from '../ai/modelCapabilityCatalog';
import { isVisionInputRejection, isVisionUnavailableReply } from '../ai/providerErrors';
import { streamByokOpenUI } from '../ai/streamClient';
import * as referenceCloner from '../ai/referenceVideoCloner';
import { createBlankProjectRecord } from '../data/starterProjects';
import { AgentRailPanel } from '../rail/AgentRailPanel';
import { ByokSettingsPanel } from '../shell/ProviderSettingsModal';
import { useStudioStore, type ByokConfig } from '../store/studioStore';
import type { DiscoveredModel } from '../types/motionDoc';

const nvidia: ByokConfig = { providerId: 'nvidia', baseUrl: 'https://integrate.api.nvidia.com/v1', model: 'nvidia/nemotron-3-ultra-550b-a55b', apiKey: 'fixture-not-a-real-key', rememberKeyLocally: false, visionPreference: 'auto' };
const textModel: DiscoveredModel = { id: nvidia.model, label: 'Nemotron 3 Ultra', contextLength: 128_000, supportsVision: false, visionSource: 'provider' };
const visionModel: DiscoveredModel = { id: 'nvidia/fixture-vl', label: 'Fixture VL', contextLength: 256_000, supportsVision: true, visionSource: 'provider' };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const referenceAnalysis: referenceCloner.ReferenceVideoAnalysis = {
  fileName: 'fixture.mp4', durationSec: 6, sourceDurationSec: 6, width: 1080, height: 1920, inferredAspect: '9:16', isDarkMood: false,
  contactSheetDataUrl: 'data:image/jpeg;base64,/9j/fixture', contactSheetThumbWidth: 480,
  detectedShots: [{ shotNumber: 1, startSec: 0, endSec: 6, durationSec: 6, avgLuma: 120, cutConfidence: 0 }],
};
const validPlan = 'root = StoryboardBlueprint("Reference Fixture", "9:16", "2.5dSpatial", 6, [s1])\ns1 = BeatRow(1, "hook", 6, "Visible fixture", "A visible fixture.", "Draw the reference artwork.", "Hold the frame.")';
const planResponse = (content = validPlan) => response({ choices: [{ message: { content }, finish_reason: 'stop' }] });

function uploadReference(container: HTMLElement) {
  fireEvent.click(screen.getByRole('button', { name: 'More composer actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Clone a video' }));
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['fixture'], 'fixture.mp4', { type: 'video/mp4' })] } });
}

function seed(models: DiscoveredModel[] = [], model = nvidia.model, version: number | null = MODEL_CATALOG_VERSION, preference: ByokConfig['visionPreference'] = 'auto') {
  const project = createBlankProjectRecord();
  const byok = { ...nvidia, model, visionPreference: preference };
  useStudioStore.setState({
    activeProject: project, selectedBeatId: project.doc.beats[0].id, selectedLayerId: null, selectedLayerIds: [], undoStack: [], redoStack: [],
    agentStageTransaction: null, agentPreviewDoc: null, agentLastReceipt: null, isProviderModalOpen: false,
    byok, byokProfiles: { nvidia: { ...byok, discoveredModels: models, modelCatalogVersion: version ?? undefined } },
  });
}

beforeEach(() => {
  clearProviderVisionRejections('nvidia');
  clearProviderVisionRejections('openai');
  clearProviderVisionRejections('meta-ai');
  clearProviderVisionRejections('ollama');
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('provider model metadata and precedence', () => {
  it('reads NVIDIA/Mistral flags, OpenRouter modalities and Gemini input limits', () => {
    expect(readProviderModelMetadata({ id: 'nvidia/example', supports_vision: false, context_window: '128k', max_completion_tokens: '8192' })).toMatchObject({ supportsVision: false, contextLength: 128_000, maxOutputTokens: 8192 });
    expect(readProviderModelMetadata({ capabilities: { vision: true, context_length: 256000 } })).toMatchObject({ supportsVision: true, contextLength: 256000 });
    expect(readProviderModelMetadata({ architecture: { modality: 'text+image->text' }, top_provider: { context_length: 131072 } })).toMatchObject({ supportsVision: true, contextLength: 131072 });
    expect(readProviderModelMetadata({ architecture: { modality: 'text->image' } })).toMatchObject({ supportsVision: false });
    expect(readProviderModelMetadata({ input_modalities: ['text', 'image'] })).toMatchObject({ supportsVision: true });
    expect(readProviderModelMetadata({ inputModalities: ['text'] })).toMatchObject({ supportsVision: false });
    expect(readProviderModelMetadata({ input: { modalities: ['text', 'image'] } })).toMatchObject({ supportsVision: true });
    expect(readProviderModelMetadata({ input: [{ type: 'image', supported: false }, { type: 'text' }] })).toMatchObject({ supportsVision: false });
    expect(readProviderModelMetadata({ inputTokenLimit: 1048576, outputTokenLimit: 8192 })).toMatchObject({ contextLength: 1048576, maxOutputTokens: 8192 });
    expect(readProviderModelMetadata({ model_info: { 'llama.context_length': 32768 }, capabilities: ['completion', 'tools'] })).toMatchObject({ supportsVision: false, contextLength: 32768 });
  });

  it('treats explicit flags as authoritative and fails closed on conflicting explicit input evidence', () => {
    expect(readProviderModelMetadata({ supports_vision: true, capabilities: ['completion'] })).toMatchObject({ supportsVision: true });
    expect(readProviderModelMetadata({ supports_vision: false, architecture: { input_modalities: ['text', 'image'] } })).toMatchObject({ supportsVision: false });
    expect(readProviderModelMetadata({ architecture: { input_modalities: ['text', 'image'] }, capabilities: ['completion'] })).toMatchObject({ supportsVision: true });
    expect(readProviderModelMetadata({ input_modalities: ['image'], architecture: { modality: 'text->text' } })).toMatchObject({ supportsVision: false });
    expect(readProviderModelMetadata({ features: ['completion', 'vision'] })).toMatchObject({ supportsVision: true });
    expect(readProviderModelMetadata({ capabilities: ['completion'] })).toMatchObject({ supportsVision: false });
    expect(readProviderModelMetadata({ features: ['tools'] })).not.toHaveProperty('supportsVision');
    expect(readProviderModelMetadata({ vision: 'image' })).toMatchObject({ supportsVision: true });
    expect(readProviderModelMetadata({ vision: 'none' })).toMatchObject({ supportsVision: false });
  });

  it('does not use provider-wide flags, unknown namespaces, manual enable or output generation as vision evidence', () => {
    expect(resolveModelVision('nvidia', nvidia.model, 'enabled')).toMatchObject({ supported: false, allowed: false, reason: 'unknown' });
    expect(resolveModelVision('openai', 'custom/gpt-4o')).toMatchObject({ supported: false, allowed: false, reason: 'unknown' });
    expect(resolveModelVision('openai', 'dall-e-3')).toMatchObject({ supported: false, allowed: false, reason: 'unsupported' });
    expect(resolveModelVision('openai', 'gpt-4o-audio-preview')).toMatchObject({ supported: false, allowed: false, reason: 'unsupported' });
    expect(resolveModelVision('openai', 'gpt-4o')).toMatchObject({ supported: true, allowed: true, reason: 'catalog', source: 'catalog' });
    expect(resolveModelVision('openai', 'gpt-4o', 'auto', { supportsVision: false, visionSource: 'provider' })).toMatchObject({ supported: false, allowed: false, reason: 'unsupported', source: 'provider' });
    expect(resolveModelVision('nvidia', 'fixture-vl', 'auto', { supportsVision: true, visionSource: 'provider' })).toMatchObject({ supported: true, allowed: true, reason: 'provider' });
    expect(enrichDiscoveredModel('openai', { id: 'gpt-4o', label: 'GPT-4o', supportsVision: false })).toMatchObject({ supportsVision: false, visionSource: 'provider' });
    expect(resolveModelVision('openai', 'gpt-4o', 'disabled')).toMatchObject({ supported: true, allowed: false, reason: 'disabled' });
    expect(resolveModelVision('openai', 'gpt-4o', 'disabled', false)).toMatchObject({ supported: false, allowed: false, reason: 'unsupported' });
  });

  it('scopes runtime rejections to endpoints and clears them on Refresh', () => {
    markEndpointTextOnly('nvidia', visionModel.id, nvidia.baseUrl);
    expect(resolveModelVision('nvidia', visionModel.id, 'auto', visionModel, nvidia.baseUrl)).toMatchObject({ allowed: false, reason: 'rejected', source: 'rejected' });
    expect(resolveModelVision('nvidia', visionModel.id, 'disabled', visionModel, nvidia.baseUrl)).toMatchObject({ allowed: false, reason: 'rejected' });
    expect(resolveModelVision('nvidia', visionModel.id, 'auto', visionModel, 'https://other.example/v1')).toMatchObject({ allowed: true });
    clearEndpointTextOnly('nvidia', visionModel.id, nvidia.baseUrl);
    expect(resolveModelVision('nvidia', visionModel.id, 'auto', visionModel, nvidia.baseUrl)).toMatchObject({ allowed: true });
    markEndpointTextOnly('nvidia', 'custom-not-in-list', nvidia.baseUrl);
    seed([visionModel]);
    useStudioStore.getState().setDiscoveredModelsForProvider('nvidia', [visionModel]);
    expect(resolveModelVision('nvidia', 'custom-not-in-list', 'auto', true, nvidia.baseUrl)).toMatchObject({ allowed: true });
  });

  it('migrates legacy guesses without losing selection/context and normalizes manual enable', () => {
    const restored = restoreDiscoveredModelCatalog([{ ...visionModel, visionSource: 'catalog' }, textModel], undefined);
    expect(restored).toEqual([{ id: visionModel.id, label: visionModel.label, contextLength: 256000 }, { id: textModel.id, label: textModel.label, contextLength: 128000 }]);
    expect(restoreDiscoveredModelCatalog([textModel], MODEL_CATALOG_VERSION)).toEqual([textModel]);
    expect(normalizeVisionPreference('enabled')).toBe('auto');
    expect(normalizeVisionPreference('disabled')).toBe('disabled');
    seed([textModel], nvidia.model, null, 'enabled');
    useStudioStore.getState().updateByok({ visionPreference: 'enabled' });
    expect(useStudioStore.getState().byok).toMatchObject({ model: nvidia.model, visionPreference: 'auto' });
    expect(useStudioStore.getState().byokProfiles.nvidia.discoveredModels).toEqual([textModel]);
    useStudioStore.getState().updateByok({ apiKey: 'new-fixture-key' });
    expect(useStudioStore.getState().byokProfiles.nvidia).toMatchObject({ model: nvidia.model, discoveredModels: [], modelCatalogVersion: undefined });
  });
});

describe('discovery and transport', () => {
  it('preserves provider metadata through cloud discovery and does not promote catalog guesses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ ok: true, models: [
      { id: nvidia.model, label: 'Nemotron', context_length: 128000, supports_vision: false, visionSource: 'provider' },
      { id: 'nvidia/fixture-vl', label: 'Fixture VL', architecture: { input_modalities: ['text', 'image'] } },
      { id: 'nvidia/fixture-unknown', label: 'Unknown' },
    ] })));
    const result = await discoverProviderModels({ providerId: 'nvidia', baseUrl: nvidia.baseUrl, apiKey: nvidia.apiKey });
    expect(result.ok).toBe(true);
    expect(result.models).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: nvidia.model, supportsVision: false, visionSource: 'provider', contextLength: 128000 }),
      expect.objectContaining({ id: 'nvidia/fixture-vl', supportsVision: true, visionSource: 'provider' }),
      expect.objectContaining({ id: 'nvidia/fixture-unknown' }),
    ]));
    expect(result.models[2]).not.toHaveProperty('supportsVision');
    expect(result.models[2]).not.toHaveProperty('visionSource');
  });

  it('queries native Ollama capabilities when the OpenAI list omits them', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ data: [{ id: 'fixture:latest' }] })).mockResolvedValueOnce(response({ capabilities: ['completion', 'vision'], model_info: { 'fixture.context_length': 32768 } }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await discoverProviderModels({ providerId: 'ollama', baseUrl: 'http://localhost:11434/v1', apiKey: '' });
    expect(result.models[0]).toMatchObject({ id: 'fixture:latest', supportsVision: true, visionSource: 'provider', contextLength: 32768 });
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:11434/api/show');
  });

  it('blocks unknown and explicit text-only images before fetch while allowing verified metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const common = { byok: nvidia, system: 'fixture', userPrompt: 'fixture', imageDataUrl: 'data:image/jpeg;base64,/9j/fixture' };
    const unknown = await streamByokOpenUI(common);
    expect(unknown).toMatchObject({ ok: false, retryable: false, error: { code: 'vision_not_supported' } });
    expect(fetchMock).not.toHaveBeenCalled();
    const disabled = await streamByokOpenUI({ ...common, visionCapability: textModel });
    expect(disabled.error?.code).toBe('vision_not_supported');
    expect(fetchMock).not.toHaveBeenCalled();
    const allowed = await streamByokOpenUI({ ...common, byok: { ...nvidia, model: visionModel.id }, visionCapability: visionModel });
    expect(allowed.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).imageDataUrl).toMatch(/^data:image\/jpeg/);
  });

  it('marks an explicit provider rejection, but not size/format errors or unrelated 400s', async () => {
    expect(isVisionInputRejection({ status: 400, bodyText: 'This model does not support image input.' })).toBe(true);
    expect(isVisionInputRejection({ status: 415 })).toBe(true);
    expect(isVisionInputRejection({ status: 400, bodyText: 'The model is text-only.' })).toBe(true);
    expect(isVisionInputRejection({ status: 400, bodyText: 'Only supports images up to 20 MB.' })).toBe(false);
    expect(isVisionInputRejection({ status: 415, bodyText: 'Unsupported image format.' })).toBe(false);
    expect(isVisionInputRejection({ status: 400, bodyText: 'Invalid temperature.' })).toBe(false);
    expect(isVisionUnavailableReply('I cannot see the attached image.')).toBe(true);
    expect(isVisionUnavailableReply('No image was attached.')).toBe(true);
    expect(isVisionUnavailableReply('I don’t see an attached image.')).toBe(true);
    expect(isVisionUnavailableReply('I do not see an image attached.')).toBe(true);
    expect(isVisionUnavailableReply('I cannot access the attachment.')).toBe(true);
    expect(isVisionUnavailableReply('I cannot read the text in this image, but I can see the layout.')).toBe(false);
    expect(isVisionUnavailableReply('I cannot see the text in this image, but I can see the layout.')).toBe(false);
    expect(isVisionInputRejection({ bodyText: 'I am a text-only model.' })).toBe(true);
    expect(isVisionInputRejection({ bodyText: 'I do not have vision capabilities.' })).toBe(true);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ error: { code: 'invalid_request', message: 'The model does not support image input.' } }, 400)));
    const result = await streamByokOpenUI({ byok: { ...nvidia, model: visionModel.id }, visionCapability: visionModel, system: 'fixture', userPrompt: 'fixture', imageDataUrl: 'data:image/jpeg;base64,/9j/fixture' });
    expect(result).toMatchObject({ ok: false, retryable: false, error: { code: 'invalid_request' } });
    expect(resolveModelVision('nvidia', visionModel.id, 'auto', visionModel, nvidia.baseUrl)).toMatchObject({ allowed: false, reason: 'rejected' });
  });
});

describe('BYOK and Clone UI', () => {
  it('shows a saved-catalog warning, refreshes explicitly, and puts the eye beside context', async () => {
    seed([textModel, { ...visionModel, supportsVision: undefined, visionSource: undefined }], nvidia.model, null);
    const fetchMock = vi.fn().mockResolvedValue(response({ ok: true, models: [textModel, visionModel] }));
    vi.stubGlobal('fetch', fetchMock);
    render(<ByokSettingsPanel embedded />);
    expect(screen.getByText(/Saved catalog: click Refresh/i)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    const list = screen.getByRole('listbox', { name: 'Discovered Provider Models' });
    const textOption = within(list).getByRole('option', { name: /nemotron-3-ultra/i });
    const visionOption = within(list).getByRole('option', { name: /fixture-vl/i });
    expect(within(textOption).queryByTestId('model-vision-icon')).toBeNull();
    expect(within(visionOption).queryByTestId('model-vision-icon')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh (2)' }));
    await waitFor(() => expect(within(visionOption).getByTestId('model-vision-icon')).toBeTruthy());
    expect(within(visionOption).getByTestId('model-vision-icon').nextElementSibling?.textContent).toBe('256k ctx');
    expect(within(visionOption).getByTestId('model-vision-icon').getAttribute('title')).toContain('provider metadata');
    expect(screen.queryByText(/Saved catalog: click Refresh/i)).toBeNull();
    expect(useStudioStore.getState().byok.model).toBe(nvidia.model);
    expect(useStudioStore.getState().byok.apiKey).toBe(nvidia.apiKey);
  });

  it('shows an in-chat block before the gallery for unknown, unsupported and disabled models', () => {
    seed([textModel], nvidia.model);
    const picker = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    render(<AgentRailPanel />);
    const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More composer actions' }));
    openMenu(); fireEvent.click(screen.getByRole('menuitem', { name: 'Clone a video' }));
    expect(picker).not.toHaveBeenCalled();
    expect(screen.getByText(/does not support image input/i)).toBeTruthy();
    expect(screen.getByText(/gallery was not opened/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open BYOK Vault' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open BYOK Vault' }));
    expect(useStudioStore.getState().isProviderModalOpen).toBe(true);

    act(() => { useStudioStore.setState({ byok: { ...nvidia, model: 'nvidia/unknown', visionPreference: 'auto' } }); });
    openMenu(); fireEvent.click(screen.getByRole('menuitem', { name: 'Clone a video' }));
    expect(picker).not.toHaveBeenCalled();
    expect(screen.getByText(/cannot verify image input/i)).toBeTruthy();

    act(() => { useStudioStore.setState({ byok: { ...nvidia, model: visionModel.id, visionPreference: 'disabled' }, byokProfiles: { nvidia: { ...nvidia, model: visionModel.id, discoveredModels: [visionModel], modelCatalogVersion: MODEL_CATALOG_VERSION } } }); });
    openMenu(); fireEvent.click(screen.getByRole('menuitem', { name: 'Clone a video' }));
    expect(picker).not.toHaveBeenCalled();
    expect(screen.getByText(/image input is disabled/i)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Analyze pacing only' }).length).toBeGreaterThan(0);
  });

  it('opens the gallery for verified vision and keeps pacing-only explicitly separate', () => {
    seed([visionModel], visionModel.id);
    const picker = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    render(<AgentRailPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'More composer actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clone a video' }));
    expect(picker).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/editable approximation/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'More composer actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Analyze pacing only' }));
    expect(picker).toHaveBeenCalledTimes(2);
  });

  it('stops a 200 response that says it cannot see the attachment, even if it includes a valid plan', async () => {
    seed([visionModel], visionModel.id);
    vi.spyOn(referenceCloner, 'analyzeReferenceVideoFile').mockResolvedValue(referenceAnalysis);
    const fetchMock = vi.fn().mockResolvedValue(planResponse(`I cannot see the attached image.\n\n${validPlan}`));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<AgentRailPanel />);
    uploadReference(container);
    await waitFor(() => expect(screen.getByText(/no text-only plan was saved/i)).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).imageDataUrl).toBe(referenceAnalysis.contactSheetDataUrl);
    expect(useStudioStore.getState().activeProject?.implementationPlan).toBeUndefined();
  });

  it('does not save a late plan after the owner switches models during a visual request', async () => {
    const other: DiscoveredModel = { ...visionModel, id: 'nvidia/other-vl', label: 'Other VL' };
    seed([visionModel, other], visionModel.id);
    vi.spyOn(referenceCloner, 'analyzeReferenceVideoFile').mockResolvedValue(referenceAnalysis);
    let release!: (value: Response) => void;
    const fetchMock = vi.fn().mockImplementation(() => new Promise<Response>((resolve) => { release = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = render(<AgentRailPanel />);
    uploadReference(container);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).model).toBe(visionModel.id);
    act(() => { useStudioStore.getState().updateByok({ model: other.id }); });
    await act(async () => { release(planResponse()); });
    await waitFor(() => expect(screen.getByText(/selected provider, model, or connection changed/i)).toBeTruthy());
    expect(useStudioStore.getState().activeProject?.implementationPlan).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('saves a valid visual plan only when the model confirms it can inspect the contact sheet', async () => {
    seed([visionModel], visionModel.id);
    vi.spyOn(referenceCloner, 'analyzeReferenceVideoFile').mockResolvedValue(referenceAnalysis);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(planResponse(`I can see the attached reference.\n\n${validPlan}`)));
    const { container } = render(<AgentRailPanel />);
    uploadReference(container);
    await waitFor(() => expect(useStudioStore.getState().activeProject?.implementationPlan?.title).toBe('Reference Fixture'));
    expect(useStudioStore.getState().activeProject?.implementationPlan?.beats[0]).toMatchObject({ referenceShots: [{ shotIndex: 1 }] });
  });
});

describe('honest pacing and clone messages', () => {
  it('does not invent cuts for a continuous shot and still samples 12 frames', () => {
    const samples = Array.from({ length: 12 }, (_, index) => ({ timeSec: index * 0.5, lumaGrid: [80, 81, 79, 80] }));
    const shots = referenceCloner.segmentShotsFromLumaSamples(samples, 6);
    expect(shots).toHaveLength(1);
    expect(shots[0]).toMatchObject({ startSec: 0, endSec: 6, durationSec: 6, cutConfidence: 0 });
    expect(referenceCloner.buildContactSheetSampleTimes(shots, 6, 12)).toHaveLength(12);
    expect(cloneVisionGateMessage(resolveModelVision('nvidia', nvidia.model), nvidia.model)).toContain('Click Refresh');
  });
});
