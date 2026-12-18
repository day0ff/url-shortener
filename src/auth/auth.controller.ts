import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpStatus,
  UnauthorizedException,
  Post,
  Req,
  Res,
  Render,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

const registrationValidation = new ValidationPipe({
  whitelist: true,
  transform: true,
  expectedType: RegisterDto,
  exceptionFactory: (errors) =>
    new BadRequestException(
      Object.values(errors[0]?.constraints ?? {})[0] ??
        'Check your email and password.',
    ),
});

const loginValidation = new ValidationPipe({
  whitelist: true,
  transform: true,
  expectedType: LoginDto,
});

@Controller()
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
    private readonly rateLimit: AuthRateLimitService,
  ) {}

  @Get('register')
  @Render('auth/register')
  getRegister(): { title: string } {
    return { title: 'Create an account' };
  }

  @Post('auth/register')
  async register(
    // Validate inside the handler so errors can render the form.
    @Body() body: { email?: unknown; password?: unknown } | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const form = {
      title: 'Create an account',
      email: typeof body?.email === 'string' ? body.email : undefined,
    };
    let registerDto: RegisterDto;
    try {
      registerDto = (await registrationValidation.transform(body, {
        type: 'body',
      })) as RegisterDto;
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      response.status(HttpStatus.BAD_REQUEST).render('auth/register', {
        ...form,
        error: error.message,
      });
      return;
    }

    const ip = request.ip ?? request.socket.remoteAddress ?? 'unknown';
    await this.rateLimit.reserve('register-ip', ip, 5, 600, response);

    try {
      const { sessionId } = await this.authService.register(registerDto);
      response.setHeader('Set-Cookie', this.createSessionCookie(sessionId));
      response.redirect(HttpStatus.SEE_OTHER, '/links');
    } catch (error) {
      if (error instanceof ConflictException) {
        response.status(HttpStatus.CONFLICT).render('auth/register', {
          ...form,
          error: error.message,
        });
        return;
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
  async login(
    @Body() body: { email?: unknown; password?: unknown } | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const form = {
      title: 'Log in',
      email: typeof body?.email === 'string' ? body.email : undefined,
      error: 'Invalid user name or password.',
    };
    let loginDto: LoginDto;
    try {
      loginDto = (await loginValidation.transform(body, {
        type: 'body',
      })) as LoginDto;
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      response.status(HttpStatus.BAD_REQUEST).render('auth/login', form);
      return;
    }

    const ip = request.ip ?? request.socket.remoteAddress ?? 'unknown';
    await this.rateLimit.reserve('login-ip', ip, 30, 600, response);
    const accountAttempt = await this.rateLimit.reserve(
      'login-account',
      loginDto.email.trim().toLowerCase(),
      10,
      600,
      response,
    );

    let sessionId: string;
    try {
      ({ sessionId } = await this.authService.login(loginDto));
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        response.render('auth/login', form);
        return;
      }

      await this.rateLimit.release(accountAttempt);
      throw error;
    }

    await this.rateLimit.release(accountAttempt);
    response.setHeader('Set-Cookie', this.createSessionCookie(sessionId));
    response.redirect('/links');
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
