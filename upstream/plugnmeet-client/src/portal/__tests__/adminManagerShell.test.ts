import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const managerPage = readFileSync(new URL('../pages/AdminManagerPage.tsx', import.meta.url), 'utf8');

describe('AdminManagerPage shell spacing contract', () => {
  it('does not add page padding around the shared admin layout', () => {
    expect(managerPage).not.toMatch(/<div className="[^"]*\bp-8\b[^"]*">\s*\{accessState/);
    expect(managerPage).toContain('<AdminLayout');
  });
});
