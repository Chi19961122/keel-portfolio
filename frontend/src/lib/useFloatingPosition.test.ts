import { describe, expect, it } from 'vitest';
import { fitFloatingPanel } from './useFloatingPosition';

describe('浮層位置', () => {
  const trigger = { left: 240, top: 112, bottom: 152, width: 84 };

  it('上下都放不下時留在手機視窗內，觸發器靠右也不溢位', () => {
    expect(fitFloatingPanel(trigger, 320, 440, 380, 290)).toMatchObject({
      left: 22, width: 290, top: 52, maxHeight: 380,
    });
    expect(fitFloatingPanel(trigger, 260, 300, 380, 290)).toMatchObject({
      left: 8, width: 244, top: 8, maxHeight: 284,
    });
  });

  it('可用空間足夠就靠近觸發器，選單預設與按鈕同寬', () => {
    expect(fitFloatingPanel(trigger, 720, 800, 220)).toEqual({
      left: 240, width: 84, top: 158, maxHeight: 220, placement: 'below',
    });
    expect(fitFloatingPanel({ ...trigger, top: 610, bottom: 650 }, 720, 720, 220)).toEqual({
      left: 240, width: 84, bottom: 116, maxHeight: 220, placement: 'above',
    });
  });
});
