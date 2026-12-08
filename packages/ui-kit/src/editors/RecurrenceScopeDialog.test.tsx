import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import { RecurrenceScopeDialog } from './RecurrenceScopeDialog.js';

function show(over: Partial<Parameters<typeof RecurrenceScopeDialog>[0]> = {}) {
  const onApply = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <I18nProvider locale="en-US">
      <RecurrenceScopeDialog
        isOpen
        onOpenChange={onOpenChange}
        onApply={onApply}
        isFirst={false}
        exceptionsAfter={0}
        exceptionsTotal={0}
        {...over}
      />
    </I18nProvider>,
  );
  return { onApply, onOpenChange };
}

describe('RecurrenceScopeDialog', () => {
  it('offers all three scopes and applies the chosen one', async () => {
    const { onApply, onOpenChange } = show();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    await userEvent.click(screen.getByRole('radio', { name: 'This and following' }));
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onApply).toHaveBeenCalledWith('following');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('hides "following" on the first occurrence and explains why', () => {
    show({ isFirst: true });
    expect(screen.queryByRole('radio', { name: 'This and following' })).toBeNull();
    expect(screen.getByText(/This is the first occurrence/)).toBeTruthy();
  });

  it('only offers "this" when the series is not editable', () => {
    show({ canEditSeries: false });
    expect(screen.getAllByRole('radio')).toHaveLength(1);
  });

  it('warns about orphaned exceptions', async () => {
    show({ exceptionsAfter: 2, exceptionsTotal: 3 });
    await userEvent.click(screen.getByRole('radio', { name: 'This and following' }));
    expect(screen.getByRole('status').textContent).toMatch(/2 exceptions/);
    await userEvent.click(screen.getByRole('radio', { name: 'All occurrences' }));
    expect(screen.getByRole('status').textContent).toMatch(/3 changed occurrences/);
  });
});
