import { randomBytes } from 'node:crypto';

const ALPHABET =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export const SHORT_CODE_LENGTH = 16;
const MAX_RANDOM_BYTE = 256 - (256 % ALPHABET.length);

export function generateShortCode(): string {
  let code = '';

  while (code.length < SHORT_CODE_LENGTH) {
    const bytes = randomBytes(SHORT_CODE_LENGTH);
    for (const byte of bytes) {
      if (byte >= MAX_RANDOM_BYTE) {
        continue;
      }

      code += ALPHABET[byte % ALPHABET.length];
      if (code.length === SHORT_CODE_LENGTH) {
        break;
      }
    }
  }

  return code;
}
