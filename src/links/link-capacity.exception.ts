import { ConflictException } from '@nestjs/common';

export class LinkCapacityException extends ConflictException {
  constructor() {
    super(
      'Your link capacity has been reached. Delete a link to create another.',
    );
  }
}
