import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandLogo, LlmGuideModal, triggerLlmGuideOpen } from '../shell/LlmGuideModal';

describe('Teach-any-AI popup', () => {
  it('opens from the global event and offers every download', () => {
    render(<LlmGuideModal />);
    expect(screen.queryByTestId('llm-guide-modal')).toBeNull();
    act(() => triggerLlmGuideOpen());
    expect(screen.getByTestId('llm-guide-modal')).toBeTruthy();
    expect(screen.getByText('Teach any AI to build your film')).toBeTruthy();
    for (const name of [/Complete AI guide/i, /Project JSON specification/i, /Design rules/i, /Sample project/i, /Prompt recipes/i, /Import guide/i]) {
      expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    }
    const downloads = screen.getAllByRole('link', { name: /Download/i });
    expect(downloads.length).toBeGreaterThanOrEqual(7);
    expect(downloads.some((a) => a.getAttribute('href') === '/llms-full.txt')).toBe(true);
    // One-click complete pack: the whole knowledge pack is a single download,
    // not nine individual file downloads.
    expect(screen.getByText(/ONE CLICK · ONE FILE/i)).toBeTruthy();
    const pack = screen.getByRole('link', { name: /Download complete knowledge pack/i });
    expect(pack.getAttribute('href')).toBe('/llms-full.txt');
    expect(pack.getAttribute('download')).toBe('llms-full.txt');
  });

  it('the brand logo opens the guide on click and on Enter', () => {
    render(
      <>
        <BrandLogo style={{ height: '20px' }} />
        <LlmGuideModal />
      </>
    );
    const logo = screen.getByRole('button', { name: /Teach any AI/i });
    fireEvent.click(logo);
    expect(screen.getByTestId('llm-guide-modal')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('llm-guide-modal')).toBeNull();
    fireEvent.keyDown(logo, { key: 'Enter' });
    expect(screen.getByTestId('llm-guide-modal')).toBeTruthy();
  });
});
