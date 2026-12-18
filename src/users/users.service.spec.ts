import * as argon2 from 'argon2';
import { ConfigService } from '@nestjs/config';
import { ConflictException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { User } from './user.entity';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let usersRepository: jest.Mocked<Pick<Repository<User>, 'create' | 'save'>>;
  let usersService: UsersService;
  let createdInput: Partial<User> | undefined;

  beforeEach(() => {
    usersRepository = {
      create: jest.fn(),
      save: jest.fn(),
    };
    createdInput = undefined;
    usersService = new UsersService(
      usersRepository as Repository<User>,
      new ConfigService(),
    );
  });

  it('hashes the password and creates a normalized user', async () => {
    const user = { email: 'user@example.com' } as User;
    usersRepository.create.mockImplementation((input: Partial<User>) => {
      createdInput = input;
      return user;
    });
    usersRepository.save.mockResolvedValue(user);

    const result = await usersService.create(
      ' User@Example.com ',
      'password123',
    );

    expect(result).toBe(user);
    expect(createdInput?.email).toBe('user@example.com');
    expect(typeof createdInput?.passwordHash).toBe('string');
    const passwordHash = createdInput?.passwordHash;
    expect(passwordHash).not.toBe('password123');
    await expect(argon2.verify(passwordHash!, 'password123')).resolves.toBe(
      true,
    );
  });

  it('translates duplicate email errors into a conflict', async () => {
    usersRepository.create.mockReturnValue({} as User);
    usersRepository.save.mockRejectedValue({ code: '23505' });

    await expect(
      usersService.create('user@example.com', 'password123'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
