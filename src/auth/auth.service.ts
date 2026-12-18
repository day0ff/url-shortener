import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { UsersService } from '../users/users.service';
import { RedisService } from '../redis/redis.service';
import { User } from '../users/user.entity';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService,
  ) {}

  async register(registerDto: RegisterDto): Promise<{ sessionId: string }> {
    const user = await this.usersService.create(
      registerDto.email,
      registerDto.password,
    );
    return { sessionId: await this.createSession(user) };
  }

  async login(loginDto: LoginDto): Promise<{ sessionId: string; user: User }> {
    const user = await this.usersService.findByEmail(loginDto.email);
    if (!user || !(await argon2.verify(user.passwordHash, loginDto.password))) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    return { sessionId: await this.createSession(user), user };
  }

  private async createSession(user: User): Promise<string> {
    const sessionId = randomBytes(32).toString('hex');
    const ttl = Number(this.configService.get('SESSION_TTL', 86400));
    await this.redisService.set(`session:${sessionId}`, user.id, ttl);
    return sessionId;
  }

  async logout(sessionId: string | null): Promise<void> {
    if (sessionId) {
      await this.redisService.delete(`session:${sessionId}`);
    }
  }

  getSessionId(cookieHeader?: string): string | null {
    const sessionCookie = cookieHeader
      ?.split(';')
      .map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith('sessionId='));
    return sessionCookie ? decodeURIComponent(sessionCookie.slice(10)) : null;
  }

  async getUserFromSession(sessionId: string): Promise<User | null> {
    const userId = await this.redisService.get(`session:${sessionId}`);
    return userId ? this.usersService.findById(userId) : null;
  }

  getPublicUser(user: User): { id: string; email: string; createdAt: Date } {
    return { id: user.id, email: user.email, createdAt: user.createdAt };
  }
}
