import { ConflictException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import * as argon2 from 'argon2';
import { Repository } from 'typeorm';
import { User } from './user.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly configService: ConfigService,
  ) {}

  async create(email: string, password: string): Promise<User> {
    const normalizedEmail = email.trim().toLowerCase();
    const passwordHash = await argon2.hash(password);
    const account = { email: normalizedEmail, passwordHash };
    const limit = this.configService.get<number>('MAX_REGISTERED_USERS');

    try {
      if (limit === undefined) {
        return await this.usersRepository.save(
          this.usersRepository.create(account),
        );
      }

      return await this.usersRepository.manager.transaction(
        'READ COMMITTED',
        async (manager) => {
          // Serialize registration while allowing reads and foreign-key checks.
          await manager.query('LOCK TABLE "users" IN SHARE ROW EXCLUSIVE MODE');
          const users = manager.getRepository(User);
          if (await users.existsBy({ email: normalizedEmail })) {
            throw new ConflictException(
              'An account with this email already exists.',
            );
          }
          if ((await users.count()) >= limit) {
            throw new ConflictException(
              'Registration capacity has been reached. No new accounts can be created right now.',
            );
          }
          return users.save(users.create(account));
        },
      );
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException(
          'An account with this email already exists.',
        );
      }

      throw error;
    }
  }

  findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({
      where: { email: email.trim().toLowerCase() },
    });
  }

  findById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { id } });
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === '23505'
    );
  }
}
