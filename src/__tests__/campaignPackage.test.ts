import { describe, expect, it } from 'vitest';
import { CAMPAIGN_PROFILES, planCampaignPackage } from '../export/campaignPackage';
import { motionDocSchema, type MotionDoc } from '../types/motionDoc';

function doc(aspectRatio: string): MotionDoc {
  return motionDocSchema.parse({
    title: 'Campaign',
    format: { aspectRatio, fps: 30, resolutionTier: '1080p' },
    beats: [{ id: 'b1', role: 'hook', durationSec: 3, layers: [{ id: 't1', kind: 'text', name: 'T', text: 'Hi' }] }],
  });
}

describe('campaignPackage — plan shape', () => {
  it('plans one deliverable per profile', () => {
    const plan = planCampaignPackage(doc('16:9'));
    expect(plan.deliverables).toHaveLength(CAMPAIGN_PROFILES.length);
  });

  it('marks the master profile as matching the master', () => {
    const plan = planCampaignPackage(doc('16:9'));
    const master = plan.deliverables.find((d) => d.profile.id === 'master')!;
    expect(master.matchesMaster).toBe(true);
    expect(master.frameCoverage).toBe(1);
  });

  it('reports the pixel dimensions for each profile', () => {
    const plan = planCampaignPackage(doc('16:9'), { tier: '720p' });
    const stories = plan.deliverables.find((d) => d.profile.id === 'stories')!;
    expect(stories.width).toBe(720);
    expect(stories.height).toBe(1280);
  });
});

describe('campaignPackage — honest crop reporting', () => {
  it('flags a 9:16 cut of a 16:9 master as a heavy crop', () => {
    const plan = planCampaignPackage(doc('16:9'));
    expect(plan.reviewRequired).toContain('stories');
  });

  it('does not flag a 4:5 cut of a 4:5 master', () => {
    const plan = planCampaignPackage(doc('4:5'));
    expect(plan.reviewRequired).not.toContain('portrait');
  });

  it('reports coverage as a fraction of the master frame', () => {
    const plan = planCampaignPackage(doc('16:9'));
    const stories = plan.deliverables.find((d) => d.profile.id === 'stories')!;
    // 9:16 of a 16:9 master keeps roughly a third of the frame.
    expect(stories.frameCoverage).toBeGreaterThan(0.2);
    expect(stories.frameCoverage).toBeLessThan(0.4);
  });

  it('is deterministic', () => {
    expect(planCampaignPackage(doc('16:9'))).toEqual(planCampaignPackage(doc('16:9')));
  });
});
