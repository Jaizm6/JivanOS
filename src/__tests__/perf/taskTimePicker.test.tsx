import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  TimePickerField,
  normalizeTimeHHMM,
  formatTime12hCompact,
} from '../../components/common/TimePickerField';
import { UNIFIED_MODAL_POSITION_CLASS } from '../../components/common/FormPrimitives';
import { setAnimationModePref } from '../../ui/motion';

describe('Task Time Picker fix', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setAnimationModePref('off');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    setAnimationModePref('full');
    vi.restoreAllMocks();
  });

  it('normalizes flexible time formats cleanly into HH:MM', () => {
    expect(normalizeTimeHHMM('9:5')).toBe('09:05');
    expect(normalizeTimeHHMM('09:30')).toBe('09:30');
    expect(normalizeTimeHHMM('14:45:00')).toBe('14:45');
    expect(normalizeTimeHHMM('9:30 PM')).toBe('21:30');
    expect(normalizeTimeHHMM('12:05 AM')).toBe('00:05');
    expect(normalizeTimeHHMM('12:00 PM')).toBe('12:00');
    expect(normalizeTimeHHMM('invalid')).toBe('');
    expect(normalizeTimeHHMM('')).toBe('');
    expect(formatTime12hCompact('21:30')).toBe('9:30 PM');
  });

  it('does not block form inputs with select-none on UNIFIED_MODAL_POSITION_CLASS', () => {
    expect(UNIFIED_MODAL_POSITION_CLASS).not.toContain('select-none');
  });

  it('opens on click, picks hour/minute/AM-PM, confirms HH:MM, and supports clear', () => {
    const onChange = vi.fn();

    act(() => {
      root.render(
        <TimePickerField
          testId="trigger"
          label="From"
          value="09:00"
          allowClear
          onChange={onChange}
        />
      );
    });

    const trigger = container.querySelector('[data-testid="trigger"]') as HTMLButtonElement;
    expect(trigger).toBeTruthy();
    expect(trigger.textContent).toContain('9:00 AM');

    // Click opens portal dialog
    act(() => {
      trigger.click();
    });
    const dialog = document.body.querySelector('[data-testid="time-picker-dialog"]');
    expect(dialog).toBeTruthy();

    // Select 3:45 PM
    act(() => {
      (document.body.querySelector('[data-testid="time-picker-hour-3"]') as HTMLButtonElement).click();
      (document.body.querySelector('[data-testid="time-picker-minute-45"]') as HTMLButtonElement).click();
      (document.body.querySelector('[data-testid="time-picker-ampm-PM"]') as HTMLButtonElement).click();
    });

    expect(document.body.querySelector('[data-testid="time-picker-preview"]')?.textContent).toBe(
      '3:45 PM'
    );

    // Confirm commits 15:45
    act(() => {
      (document.body.querySelector('[data-testid="time-picker-confirm"]') as HTMLButtonElement).click();
    });
    expect(onChange).toHaveBeenCalledWith('15:45');
    expect(document.body.querySelector('[data-testid="time-picker-dialog"]')).toBeNull();

    // Re-open and Clear commits ""
    act(() => {
      trigger.click();
    });
    act(() => {
      (document.body.querySelector('[data-testid="time-picker-clear"]') as HTMLButtonElement).click();
    });
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('closes without committing on Escape and supports native input sync', () => {
    const onChange = vi.fn();

    act(() => {
      root.render(
        <TimePickerField
          testId="trigger"
          label="To"
          value=""
          placeholder="Set"
          onChange={onChange}
        />
      );
    });

    const trigger = container.querySelector('[data-testid="trigger"]') as HTMLButtonElement;
    act(() => {
      trigger.click();
    });
    expect(document.body.querySelector('[data-testid="time-picker-dialog"]')).toBeTruthy();

    // Escape cancels
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelector('[data-testid="time-picker-dialog"]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();

    // Re-open, change native input, confirm
    act(() => {
      trigger.click();
    });
    const nativeInput = document.body.querySelector(
      '[data-testid="time-picker-native-input"]'
    ) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      setter?.call(nativeInput, '18:17');
      nativeInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(document.body.querySelector('[data-testid="time-picker-preview"]')?.textContent).toBe(
      '6:17 PM'
    );
    act(() => {
      (document.body.querySelector('[data-testid="time-picker-confirm"]') as HTMLButtonElement).click();
    });
    expect(onChange).toHaveBeenCalledWith('18:17');
  });
});
