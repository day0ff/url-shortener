import {
  Body,
  ConflictException,
  Controller,
  Get,
  Post,
  Render,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';

@Controller()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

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
}
