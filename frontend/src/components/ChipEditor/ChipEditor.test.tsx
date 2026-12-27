// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@/i18n';
import { ChipEditor } from './ChipEditor';

afterEach(cleanup);

describe('標籤設定', () => {
  it('連按提交只寫一次，失敗保留內容、重試成功才清除', async () => {
    let finish!: (error: string | null) => void;
    const add = vi.fn().mockReturnValueOnce(new Promise<string | null>((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(null);
    render(<ChipEditor items={['first']} onAdd={add} onRemove={vi.fn()} placeholder="New tag" />);
    const input = screen.getByRole('textbox', { name: 'New tag' }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: ' example ' } });
    const submit = screen.getByRole('button', { name: 'Add strategy' });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith('example');
    expect(input.value).toBe(' example ');
    finish('Try again');
    expect((await screen.findByRole('alert')).textContent).toBe('Try again');
    fireEvent.click(submit);
    await waitFor(() => expect(input.value).toBe(''));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('編輯中的輸入不會因點刪除而一併寫入，刪除失敗可見提示', async () => {
    const add = vi.fn();
    const remove = vi.fn().mockResolvedValue('Read only');
    render(<ChipEditor items={['a/b']} onAdd={add} onRemove={remove} placeholder="New tag" />);
    const input = screen.getByPlaceholderText('New tag') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'draft' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: 'Remove strategy a/b' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Read only');
    expect(add).not.toHaveBeenCalled();
    expect(input.value).toBe('draft');
  });
});
