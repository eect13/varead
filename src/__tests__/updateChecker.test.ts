import { describe, expect, it } from 'vitest';
import { compareSemver } from '../data/updateChecker';

describe('updateChecker compareSemver', () => {
  it('compares standard and v-prefixed semver versions accurately', () => {
    expect(compareSemver('0.1.0', '0.1.0')).toBe(0);
    expect(compareSemver('v0.1.0', '0.1.0')).toBe(0);
    expect(compareSemver('0.1.1', '0.1.0')).toBe(1);
    expect(compareSemver('0.2.0', '0.1.9')).toBe(1);
    expect(compareSemver('1.0.0', '0.99.99')).toBe(1);
    expect(compareSemver('0.1.0', '0.2.0')).toBe(-1);
    expect(compareSemver('v0.2.0-beta.1', '0.1.9')).toBe(1);
  });
});
