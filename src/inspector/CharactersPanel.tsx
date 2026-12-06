import React, { useMemo, useState } from 'react';
import { Bone, Cat, Lamp, PersonStanding, Bot, Stamp, RotateCcw } from 'lucide-react';
import { BUILTIN_RIGS, buildRigLayers, resolveRigDefinition } from '../ai/rigLibrary';
import { applyStudioEdits } from '../ai/studioEdits';
import { useStudioStore } from '../store/studioStore';
import type { MotionDoc, RigDefinition } from '../types/motionDoc';

/**
 * Phase 8 — Characters & Props tab. Mascots are rig data (characters AND
 * movable objects): pick a skeleton family, fit proportions/colors, choose a
 * pose/clip, stamp it on the beat, then pose joints live. Everything commits
 * through the same store transactions the canvas uses — what you pose here is
 * what Stage and export render.
 */

const FAMILY_ICONS: Record<string, React.ReactNode> = {
  'soft-character': <PersonStanding size={14} />,
  'humanoid-editorial': <PersonStanding size={14} />,
  'mecha-bot': <Bot size={14} />,
  'desk-lamp': <Lamp size={14} />,
  'robot-arm': <Bot size={14} />,
  quadruped: <Cat size={14} />,
};

export const CharactersPanel: React.FC = () => {
  const activeProject = useStudioStore((s) => s.activeProject);
  const selectedBeatId = useStudioStore((s) => s.selectedBeatId);
  const selectedLayerId = useStudioStore((s) => s.selectedLayerId);
  const selectLayer = useStudioStore((s) => s.selectLayer);
  const updateLayersLive = useStudioStore((s) => s.updateLayersLive);
  const commitLayerDrag = useStudioStore((s) => s.commitLayerDrag);
  const [familyId, setFamilyId] = useState('soft-character');
  const [dimension, setDimension] = useState<'2d' | '3d'>('2d');
  const [poseId, setPoseId] = useState<string>('');
  const [clipId, setClipId] = useState<string>('');
  const [jointAngles, setJointAngles] = useState<Record<string, number>>({});
  const [colors, setColors] = useState({ body: '', belly: '', accent: '', ink: '' });
  const [squashEnabled, setSquashEnabled] = useState(true);
  const [status, setStatus] = useState('');

  const doc = activeProject?.doc;
  const beat = doc?.beats.find((b) => b.id === selectedBeatId) ?? doc?.beats[0];
  const families = useMemo(() => [...BUILTIN_RIGS, ...(doc?.rigDefinitions ?? [])], [doc?.rigDefinitions]);
  const family: RigDefinition | undefined = families.find((f) => f.id === familyId) ?? families[0];
  const selectedAnchor = beat?.layers.find((l) => l.id === selectedLayerId && l.kind === 'rig_anchor');
  const liveDef = selectedAnchor ? resolveRigDefinition(doc, selectedAnchor.rig?.rigId ?? '') : undefined;

  if (!activeProject || !doc || !beat) return null;

  const commit = (summary: string, mutate: (current: MotionDoc) => MotionDoc, selectAnchorId?: string) => {
    const state = useStudioStore.getState();
    const project = state.activeProject;
    if (!project) return;
    try {
      const next = mutate(project.doc);
      state.beginLayerDrag();
      useStudioStore.setState({ activeProject: { ...project, doc: next } });
      state.commitLayerDrag(summary);
      if (selectAnchorId) selectLayer(selectAnchorId);
      setStatus(summary);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not apply that rig change.');
    }
  };

  const stamp = () => {
    if (!family) return;
    const def = { ...family, body: colors.body || family.body, belly: colors.belly || family.belly, accent: colors.accent || family.accent, ink: colors.ink || family.ink };
    commit(`Stamped ${family.name} (${dimension.toUpperCase()}) on ${beat.displayName || beat.id}`, (current) => {
      const next = structuredClone(current);
      const target = next.beats.find((b) => b.id === beat.id)!;
      const generated = buildRigLayers(beat.id, def, { dimension, poseId: poseId || undefined, clipId: clipId || undefined, jointAngles, aspectRatio: activeProject.doc.format.aspectRatio, squashStretch: squashEnabled ? { enabled: true, intensity: def.squashStretch?.intensity ?? 0.12, freqHz: def.squashStretch?.freqHz ?? 1.2 } : { enabled: false } });
      target.layers = [...target.layers.filter((l) => l.groupId !== `rig:${family.id}`), ...generated];
      return next;
    }, `${beat.id}-rig-${family.id}-root`);
  };

  const reposeSelected = (patch: { poseId?: string; clipId?: string; jointAngles?: Record<string, number> }) => {
    if (!selectedAnchor) return;
    const anchorId = selectedAnchor.id;
    commit('Re-posed rig on beat', (current) => applyStudioEdits(current, [{ operation: 'setRigPose', targetIds: [anchorId], options: { rig: patch } }]), anchorId);
  };

  const sliderJoint = (def: RigDefinition, jointId: string, deg: number) => {
    if (selectedAnchor && liveDef?.id === def.id) {
      // Live path: update the joint anchor layer rotation directly.
      const jointLayerId = `${beat.id}-rig-${def.id}-j-${jointId}`;
      const jointLayer = beat.layers.find((l) => l.id === jointLayerId);
      if (jointLayer) {
        const joint = def.joints.find((j) => j.id === jointId);
        updateLayersLive(beat.id, { [jointLayerId]: { rotationDeg: (joint?.restRotDeg ?? 0) + deg, motionKeyframes: [] } });
        return;
      }
      reposeSelected({ jointAngles: { [jointId]: deg } });
      return;
    }
    setJointAngles((prev) => ({ ...prev, [jointId]: deg }));
  };

  const poseTarget: RigDefinition | undefined = liveDef ?? family;

  return (
    <div style={{ padding: '12px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '12px', flex: '1 1 auto', minHeight: 0 }}>
      <div>
        <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Bone size={14} /> Characters &amp; Props</strong>
        <p style={{ color: 'var(--m2m-text-secondary)', margin: '6px 0 0', lineHeight: 1.45 }}>
          Mascots and movable objects are <b>rigs</b> — skeletons with joints, poses and clips. The same rig works in 2D and 3D. Cast one deliberately; the agent only introduces one when asked.
        </p>
      </div>

      <fieldset style={{ border: '1px solid var(--m2m-border-subtle)', borderRadius: '8px', padding: '10px' }}>
        <legend style={{ padding: '0 4px', fontWeight: 700 }}>Rig family</legend>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {families.map((f) => (
            <button key={f.id} type="button" className={`m2m-btn ${family?.id === f.id ? 'm2m-btn-primary' : ''}`} onClick={() => { setFamilyId(f.id); setPoseId(''); setClipId(''); setJointAngles({}); }} style={{ justifyContent: 'flex-start' }}>
              {FAMILY_ICONS[f.id] ?? <Bone size={14} />} {f.name} <small style={{ opacity: 0.7 }}>{f.kind} · {f.joints.length} joints</small>
            </button>
          ))}
        </div>
        {family && (
          <div style={{ display: 'flex', gap: '6px', marginTop: '10px', flexWrap: 'wrap' }}>
            {(['2d', '3d'] as const).map((d) => (
              <button key={d} type="button" className={`m2m-btn ${dimension === d ? 'm2m-btn-primary' : ''}`} onClick={() => setDimension(d)}>{d.toUpperCase()}</button>
            ))}
            <span style={{ alignSelf: 'center', color: 'var(--m2m-text-secondary)' }}>{dimension === '3d' ? 'Procedural Three.js (GLB stays import-only)' : 'Jointed vector layers'}</span>
          </div>
        )}
        {family && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginTop: '10px' }}>
            {(['body', 'belly', 'accent', 'ink'] as const).map((slot) => (
              <label key={slot} style={{ display: 'flex', flexDirection: 'column', gap: '3px', textTransform: 'capitalize' }}>
                {slot}
                <input type="color" value={colors[slot] || family[slot]} onChange={(e) => setColors((prev) => ({ ...prev, [slot]: e.target.value }))} style={{ width: '100%', height: '26px', padding: 0, border: 'none', background: 'none' }} />
              </label>
            ))}
          </div>
        )}
        {family && (
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', fontSize: '11px' }}>
            <input type="checkbox" checked={squashEnabled} onChange={(e) => setSquashEnabled(e.target.checked)} />
            <span>Squash &amp; Stretch + Spring Secondary Motion</span>
          </label>
        )}
        <button type="button" className="m2m-btn m2m-btn-primary" onClick={stamp} style={{ marginTop: '10px', width: '100%' }}>
          <Stamp size={13} /> Stamp on “{beat.displayName || beat.id}”
        </button>
      </fieldset>

      {poseTarget && (
        <fieldset style={{ border: '1px solid var(--m2m-border-subtle)', borderRadius: '8px', padding: '10px' }}>
          <legend style={{ padding: '0 4px', fontWeight: 700 }}>Pose — {poseTarget.name}{selectedAnchor ? ' (selected instance)' : ' (next stamp)'}</legend>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
            {poseTarget.poses.map((pose) => (
              <button key={pose.id} type="button" className={`m2m-btn ${(selectedAnchor ? selectedAnchor.rig?.poseId : poseId) === pose.id ? 'm2m-btn-primary' : ''}`} onClick={() => { if (selectedAnchor) reposeSelected({ poseId: pose.id }); else setPoseId(pose.id); }}>{pose.name}</button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
            <button type="button" className={`m2m-btn ${(selectedAnchor ? (selectedAnchor.rig?.clipId ?? '') : clipId) === '' ? 'm2m-btn-primary' : ''}`} onClick={() => { if (selectedAnchor) reposeSelected({ clipId: '' }); else setClipId(''); }}>No clip</button>
            {poseTarget.clips.map((clip) => (
              <button key={clip.id} type="button" className={`m2m-btn ${(selectedAnchor ? selectedAnchor.rig?.clipId : clipId) === clip.id ? 'm2m-btn-primary' : ''}`} onClick={() => { if (selectedAnchor) reposeSelected({ clipId: clip.id }); else setClipId(clip.id); }}>{clip.name}{clip.loop ? ' ↻' : ''}</button>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
            {poseTarget.joints.filter((j) => j.parentId).map((joint) => {
              const current = selectedAnchor ? (selectedAnchor.rig?.jointAngles?.[joint.id] ?? poseTarget.poses.find((p) => p.id === selectedAnchor.rig?.poseId)?.jointAngles[joint.id] ?? 0) : (jointAngles[joint.id] ?? poseTarget.poses.find((p) => p.id === poseId)?.jointAngles[joint.id] ?? 0);
              return (
                <label key={joint.id} style={{ display: 'grid', gridTemplateColumns: '86px 1fr 40px', alignItems: 'center', gap: '8px' }}>
                  <span>{joint.id}</span>
                  <input type="range" min={joint.minDeg ?? -170} max={joint.maxDeg ?? 170} step={1} value={current}
                    onChange={(e) => sliderJoint(poseTarget, joint.id, Number(e.target.value))}
                    onPointerUp={() => { if (selectedAnchor) commitLayerDrag(`Posed joint ${joint.id}`); }} />
                  <span className="m2m-mono" style={{ fontSize: '10px' }}>{Math.round(current)}°</span>
                </label>
              );
            })}
          </div>
          {selectedAnchor && (
            <button type="button" className="m2m-btn" onClick={() => reposeSelected({ poseId: poseTarget.poses[0]?.id, clipId: '', jointAngles: {} })} style={{ marginTop: '8px' }}>
              <RotateCcw size={12} /> Reset to {poseTarget.poses[0]?.name ?? 'rest'}
            </button>
          )}
          {!selectedAnchor && <p style={{ color: 'var(--m2m-text-secondary)', margin: '8px 0 0' }}>Tip: stamp a rig, select its anchor on the stage, then pose joints here — parts follow the skeleton.</p>}
        </fieldset>
      )}

      <fieldset style={{ border: '1px solid var(--m2m-border-subtle)', borderRadius: '8px', padding: '10px' }}>
        <legend style={{ padding: '0 4px', fontWeight: 700 }}>On this beat</legend>
        {beat.layers.filter((l) => l.kind === 'rig_anchor').length === 0 && <p style={{ color: 'var(--m2m-text-secondary)', margin: 0 }}>No rigs yet. Stamp one above — or ask the agent (“add the desk lamp rig, looking at the product”).</p>}
        {beat.layers.filter((l) => l.kind === 'rig_anchor').map((anchor) => (
          <button key={anchor.id} type="button" className={`m2m-btn ${selectedLayerId === anchor.id ? 'm2m-btn-primary' : ''}`} onClick={() => selectLayer(anchor.id)} style={{ width: '100%', justifyContent: 'space-between', marginBottom: '6px' }}>
            <span>{anchor.name}</span><small>{anchor.rig?.dimension?.toUpperCase()} · {anchor.rig?.poseId ?? 'rest'}{anchor.rig?.clipId ? ` · ${anchor.rig.clipId}` : ''}</small>
          </button>
        ))}
      </fieldset>

      {status && <p role="status" style={{ color: 'var(--m2m-text-secondary)', margin: 0 }}>{status}</p>}
      <p style={{ color: 'var(--m2m-text-secondary)', margin: 0, lineHeight: 1.45 }}>New skeletons: ask the agent to <i>defineRig</i> a custom rig (e.g. a wind-up key toy), or define one in the prompt — joints, parts, poses and clips are data, validated before they can be used.</p>
    </div>
  );
};
