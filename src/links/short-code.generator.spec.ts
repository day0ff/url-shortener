import { generateShortCode, SHORT_CODE_LENGTH } from './short-code.generator';

describe('generateShortCode', () => {
  it('generates 16-character Base62 codes', () => {
    const code = generateShortCode();

    expect(code).toHaveLength(SHORT_CODE_LENGTH);
    expect(code).toMatch(/^[a-zA-Z0-9]+$/);
  });
});
