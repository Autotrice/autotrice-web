import { describe, expect, it } from 'vitest';

import { formatLogDescriptor } from './formatLogDescriptor';
import { logCaseDescriptors } from './logCases.fixture';
import snapshot from './logCases.snapshot.json';

describe('the built-in English dictionary', () => {
  it('writes every kind and branch exactly as the app writes it in English', () => {
    expect(logCaseDescriptors().map((d) => formatLogDescriptor(d))).toEqual(snapshot);
  });
});
