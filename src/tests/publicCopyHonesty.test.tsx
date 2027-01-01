import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BenchmarkPage } from '../components/BenchmarkPage';
import { ThemeProvider } from '../context/ThemeContext';
import { jungleTheme } from '../themes/jungle';
import { evidenceStatement } from '../content/credibilityContent';

afterEach(cleanup);

describe('public benchmark page', () => {
  it('shows no invented users, testimonials or placeholder notes', () => {
    const { container } = render(
      <ThemeProvider theme={jungleTheme}>
        <BenchmarkPage onBackToHome={vi.fn()} onStartBenchmark={vi.fn()} />
      </ThemeProvider>,
    );
    const text = container.textContent ?? '';
    expect(text).toContain('What the Benchmark Records');
    // The plain statement that nothing has been published is allowed; anything else naming testimonials is not.
    expect(text).toContain(evidenceStatement);
    expect(text.split(evidenceStatement).join('')).not.toMatch(/placeholder|testimonial|n=\d+|active users|src\//i);
    expect(container.querySelector('blockquote')).toBeNull();
  });
});
