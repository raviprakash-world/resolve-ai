import {
  Body,
  Controller,
  Get,
  HttpCode,
  Ip,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type ChangePassword,
  changePasswordSchema,
  forgotPasswordSchema,
  type Login,
  loginSchema,
  type Register,
  registerSchema,
  type SetPassword,
  setPasswordSchema,
  updateProfileSchema,
} from '@resolveai/shared';
import type { Request, Response } from 'express';
import { Access, UserId } from '../access/access.js';
import { RateLimit } from '../access/rate-limit.guard.js';
import { SignUpGuard } from '../access/sign-up.guard.js';
import { AuthService } from './auth.service.js';
import { RefreshCookie } from './refresh-cookie.js';
import { SessionService } from './session.service.js';

// Generous, because a whole office can share one IP address. AuthService adds limits per account.
const PER_IP = { max: 100, seconds: 900 };

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly cookie: RefreshCookie,
  ) {}

  @Post('register')
  @Access('public')
  @UseGuards(SignUpGuard)
  @RateLimit(PER_IP)
  @HttpCode(204)
  @ApiOperation({ summary: 'Emails a link that confirms the address and sets the password' })
  async register(@Body({ schema: registerSchema }) body: Register) {
    await this.auth.register(body);
  }

  @Post('forgot-password')
  @Access('public')
  @RateLimit(PER_IP)
  @HttpCode(204)
  async forgotPassword(@Body({ schema: forgotPasswordSchema }) body: { email: string }) {
    await this.auth.forgotPassword(body.email);
  }

  @Post('set-password')
  @Access('public')
  @RateLimit(PER_IP)
  @HttpCode(200)
  @ApiOperation({ summary: 'Uses an emailed link. Signs in, and signs out all other sessions' })
  async setPassword(
    @Body({ schema: setPasswordSchema }) body: SetPassword,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.cookie.write(res, await this.auth.setPassword(body));
  }

  @Post('login')
  @Access('public')
  @RateLimit(PER_IP)
  @HttpCode(200)
  async login(
    @Body({ schema: loginSchema }) body: Login,
    @Ip() ip: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.cookie.write(res, await this.auth.login(body, ip));
  }

  @Post('refresh')
  @Access('public')
  @HttpCode(200)
  @ApiOperation({ summary: 'Swaps the refresh cookie for a new one and a new access token' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = this.cookie.read(req);
    if (!token) throw new UnauthorizedException('Sign in first');
    return this.cookie.write(res, await this.sessions.refresh(token));
  }

  @Post('logout')
  @Access('public')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = this.cookie.read(req);
    if (token) await this.sessions.end(token);
    this.cookie.clear(res);
  }

  @Post('change-password')
  @Access('user')
  @RateLimit({ max: 10, seconds: 900 })
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Signs out all other sessions' })
  async changePassword(
    @UserId() userId: string,
    @Body({ schema: changePasswordSchema }) body: ChangePassword,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.cookie.write(res, await this.auth.changePassword(userId, body));
  }
}

@ApiTags('me')
@ApiBearerAuth()
@Access('user')
@Controller('me')
export class MeController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  async me(@UserId() userId: string) {
    return { data: await this.auth.me(userId) };
  }

  @Patch()
  @HttpCode(204)
  async update(
    @UserId() userId: string,
    @Body({ schema: updateProfileSchema }) body: { name: string },
  ) {
    await this.auth.updateProfile(userId, body.name);
  }
}
