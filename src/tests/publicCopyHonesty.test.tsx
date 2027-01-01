import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BenchmarkPage } from '../components/BenchmarkPage';
import { ThemeProvider } from '../context/ThemeContext';
import { jungleTheme } from '../themes/jungle';

afterEach(cleanup);

describe('public benchmark page', () => {
  it('shows no invented users, testimonials or placeholder notes', () => {
    const { container } = render(
      <ThemeProvider theme={jungleTheme}>
        <BenchmarkPage onBackToHome={vi.fn()} onStartBenchmark={vi.fn()} />
      </ThemeProvider>,
    );
    const text = container.textContent ?? '';
    expect(text).toContain('How to read your benchmark');
    expect(text).not.toMatch(/placeholder|testimonial|n=\d+|active users|src\//i);
    expect(container.querySelector('blockquote')).toBeNull();
  });
});
