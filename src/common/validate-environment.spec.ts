import { validateEnvironment } from './validate-environment';

describe('validateEnvironment', () => {
  it('preserves unset settings and unrelated environment values', () => {
    expect(validateEnvironment({ PORT: '3000' })).toEqual({ PORT: '3000' });
  });

  it('parses the configured values', () => {
    expect(
      validateEnvironment({
        SHORT_CODE_LENGTH: '6',
        MAX_REGISTERED_USERS: '100',
        MAX_LINKS_PER_USER: String(Number.MAX_SAFE_INTEGER),
      }),
    ).toEqual({
      SHORT_CODE_LENGTH: 6,
      MAX_REGISTERED_USERS: 100,
      MAX_LINKS_PER_USER: Number.MAX_SAFE_INTEGER,
    });
  });

  it.each([
    ['SHORT_CODE_LENGTH', '3'],
    ['SHORT_CODE_LENGTH', '17'],
    ['MAX_REGISTERED_USERS', '0'],
    ['MAX_REGISTERED_USERS', ''],
    ['MAX_LINKS_PER_USER', '1.5'],
    ['MAX_LINKS_PER_USER', '-1'],
    ['MAX_LINKS_PER_USER', '9007199254740992'],
    ['MAX_LINKS_PER_USER', 'invalid'],
  ])('rejects invalid %s value %j', (name, value) => {
    expect(() => validateEnvironment({ [name]: value })).toThrow(name);
  });
});
