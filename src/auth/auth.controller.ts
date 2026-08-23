import {
  Body,
  ConflictException,
  Controller,
  Get,
  UnauthorizedException,
  Post,
  Req,
  Res,
  Render,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

@Controller()
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  @Get('register')
  @Render('auth/register')
  getRegister(): { title: string } {
    return { title: 'Create an account' };
  }

  @Post('auth/register')
  @Render('auth/register')
  async register(@Body() registerDto: RegisterDto): Promise<{
    title: string;
    email?: string;
    success?: boolean;
    error?: string;
  }> {
    try {
      await this.authService.register(registerDto);
      return {
        title: 'Create an account',
        success: true,
      };
    } catch (error) {
      if (error instanceof ConflictException) {
        return {
          title: 'Create an account',
          email: registerDto.email,
          error: error.message,
        };
      }

      throw error;
    }
  }

  @Get(['login', 'auth/login'])
  @Render('auth/login')
  getLogin(): { title: string } {
    return { title: 'Log in' };
  }

  @Post('auth/login')
  @Render('auth/login')
  async login(
    @Body() loginDto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ title: string; success?: boolean; error?: string }> {
    try {
      const { sessionId } = await this.authService.login(loginDto);
      response.setHeader('Set-Cookie', this.createSessionCookie(sessionId));
      response.redirect('/links');
      return { title: 'Log in', success: true };
    } catch (error) {
      return {
        title: 'Log in',
        error: error instanceof Error ? error.message : 'Unable to log in.',
      };
    }
  }

  @Post('auth/logout')
  async logout(
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    await this.authService.logout(
      this.authService.getSessionId(request.headers.cookie),
    );
    response.setHeader('Set-Cookie', this.clearSessionCookie());
    response.redirect('/login');
  }

  @Get('auth/me')
  async me(
    @Req() request: Request,
  ): Promise<ReturnType<AuthService['getPublicUser']>> {
    const sessionId = this.authService.getSessionId(request.headers.cookie);
    const user = sessionId
      ? await this.authService.getUserFromSession(sessionId)
      : null;
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }

    return this.authService.getPublicUser(user);
  }

  private createSessionCookie(sessionId: string): string {
    const maxAge = Number(this.configService.get('SESSION_TTL', 86400));
    const secure = this.configService.get('NODE_ENV') === 'production';
    return `sessionId=${encodeURIComponent(sessionId)}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  }

  private clearSessionCookie(): string {
    return 'sessionId=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax';
  }
}
