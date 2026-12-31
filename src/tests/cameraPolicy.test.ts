import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('camera and microphone policy', () => {
  it('lets the site use the camera and blocks the microphone on Vercel', () => {
    const config = JSON.parse(read('vercel.json')) as {
      headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    const policy = config.headers
      ?.find(rule => rule.source === '/(.*)')
      ?.headers.find(header => header.key === 'Permissions-Policy')?.value;
    expect(policy).toContain('camera=(self)');
    expect(policy).toContain('microphone=()');
  });

  it('asks for the camera without sound', () => {
    const session = read('src/components/BodySwipeSession.tsx');
    expect(session).toContain('audio: false');
    expect(session).not.toMatch(/audio:\s*true/);
  });
});
