import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { BodyControlPanel } from '../components/BodyControlPanel';
import { ThemeProvider } from '../context/ThemeContext';
import { jungleTheme } from '../themes/jungle';
import type { BodyControlSettings } from '../types/game';
import { DEFAULT_BODY_CONTROL_SETTINGS, canChooseAgeGroup } from '../utils/ageGate';

describe('age step latch on this device', () => {
  it('keeps an under-18 pick from being switched to 18 or over', () => {
    expect(canChooseAgeGroup(null, '18plus')).toBe(true);
    expect(canChooseAgeGroup('18plus', '13to17')).toBe(true);
    expect(canChooseAgeGroup('13to17', '18plus')).toBe(false);
    expect(canChooseAgeGroup('under13', '18plus')).toBe(false);
    expect(canChooseAgeGroup('under13', '13to17')).toBe(true);
    expect(canChooseAgeGroup('13to17', 'under13')).toBe(true);
  });

  it('disables 18 or over in the panel once 13 to 17 is picked, and body stays off', () => {
    const Harness = () => {
      const [settings, setSettings] = useState<BodyControlSettings>({ ...DEFAULT_BODY_CONTROL_SETTINGS });
      return (
        <>
          <BodyControlPanel settings={settings} onChange={setSettings} />
          <output data-testid="age">{settings.ageGroup ?? 'none'}</output>
        </>
      );
    };
    render(
      <ThemeProvider theme={jungleTheme}>
        <Harness />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '13 to 17' }));
    const adult = screen.getByRole('button', { name: '18 or over' });
    expect(adult).toBeDisabled();
    fireEvent.click(adult);
    expect(screen.getByTestId('age')).toHaveTextContent('13to17');
    expect(screen.getByRole('button', { name: 'Body (camera, beta)' })).toBeDisabled();
  });
});
