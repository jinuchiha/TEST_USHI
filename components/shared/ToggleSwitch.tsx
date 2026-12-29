import React from 'react';
import { ICONS } from '../../constants';

interface ToggleSwitchProps {
  isOn: boolean;
  handleToggle: () => void;
}

/** Theme switch. A real button (keyboard and screen-reader reachable), not a clickable div. */
const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ isOn, handleToggle }) => (
  <button
    type="button"
    onClick={handleToggle}
    aria-pressed={isOn}
    aria-label={isOn ? 'Switch to light theme' : 'Switch to dark theme'}
    title={isOn ? 'Light theme' : 'Dark theme'}
    className="grid h-9 w-9 place-items-center rounded-md text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary"
  >
    {isOn ? ICONS.sun('h-[18px] w-[18px]') : ICONS.moon('h-[18px] w-[18px]')}
  </button>
);

export default ToggleSwitch;
