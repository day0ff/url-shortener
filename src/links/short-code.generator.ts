import { randomBytes } from 'node:crypto';

const ALPHABET =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export const SHORT_CODE_LENGTH = 16;
const MAX_RANDOM_BYTE = 256 - (256 % ALPHABET.length);

export function generateShortCode(length = SHORT_CODE_LENGTH): string {
  let code = '';

  do {
    code = '';
    while (code.length < length) {
      const bytes = randomBytes(length);
      for (const byte of bytes) {
        if (byte >= MAX_RANDOM_BYTE) {
          continue;
        }

        code += ALPHABET[byte % ALPHABET.length];
        if (code.length === length) {
          break;
        }
      }
    }
  } while (code.toLowerCase() === 'dashboard');

  return code;
}
