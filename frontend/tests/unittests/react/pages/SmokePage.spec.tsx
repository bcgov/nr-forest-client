import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { SmokePage } from '@react/pages/SmokePage';

describe('SmokePage', () => {
  afterEach(() => {
    delete document.documentElement.dataset.carbonTheme;
  });

  it('renders Carbon React components next to the page content', async () => {
    render(<SmokePage />);

    expect(screen.getByRole('heading', { name: 'React smoke page' })).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Clicked 0 times' }));

    expect(screen.getByRole('button', { name: 'Clicked 1 times' })).toBeTruthy();
  });

  it('shows the theme that public/theme-init.js put on the document', () => {
    document.documentElement.dataset.carbonTheme = 'g100';

    render(<SmokePage />);

    expect(screen.getByText('g100')).toBeTruthy();
  });

  it('links back to the app with a normal link, which is a full page load', () => {
    render(<SmokePage />);

    expect(screen.getByRole('link', { name: 'Back to the app' }).getAttribute('href')).toBe(
      '/landing',
    );
  });
});
