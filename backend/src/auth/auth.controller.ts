import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { CurrentUser, Public, TokenService } from '@nestjs/authentication';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CredentialsService } from './credentials.service.js';
import { SignupDto } from './dto/signup.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { REFRESH_COOKIE, clearRefreshCookie, setRefreshCookie } from './refresh-cookie.js';
import type { AuthUser } from '../users/user.types.js';

/** What signup and login return, as the contract fixes it. */
interface AuthResponse {
  token: string;
  expiresIn: number;
  user: AuthUser;
}

/**
 * `/api/auth`. Signup and login paths and bodies are fixed by the contest
 * contract. The access token goes in the body (the client keeps it in memory);
 * the refresh token only ever travels in the httpOnly cookie.
 */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentials: CredentialsService,
    private readonly tokens: TokenService,
  ) {}

  /** 201 with the new user and a token; 409 when the email is taken. */
  @Public()
  @Post('signup')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async signup(@Body() body: SignupDto, @Res({ passthrough: true }) res: Response): Promise<AuthResponse> {
    const user = await this.credentials.register(body.name, body.email, body.password);
    return this.signIn(user, 'signup', res);
  }

  /** 200: sign-in creates no resource. 401 with one message for an unknown email or a wrong password. */
  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(@Body() body: LoginDto, @Res({ passthrough: true }) res: Response): Promise<AuthResponse> {
    const user = await this.credentials.verify(body.email, body.password);
    if (!user) throw new UnauthorizedException('Invalid email or password');
    return this.signIn(user, 'password', res);
  }

  /**
   * Swaps the refresh cookie for a new access token and rotates the cookie.
   * A reused token revokes its whole family (theft detection): 401, sign in again.
   */
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<{ token: string; expiresIn: number }> {
    const current = readRefreshCookie(req);
    if (!current) throw new UnauthorizedException('No refresh token');
    try {
      const pair = await this.tokens.refresh(current);
      setRefreshCookie(res, pair.refreshToken);
      return { token: pair.accessToken, expiresIn: pair.expiresIn };
    } catch (error) {
      clearRefreshCookie(res); // a refused token will never work again
      throw error; // RefreshTokenError answers 401
    }
  }

  /** 204. Revokes this device's refresh token; the access token lapses within 15 minutes. */
  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const current = readRefreshCookie(req);
    if (current) await this.tokens.revoke(current);
    clearRefreshCookie(res);
  }

  /** The signed-in user, role included, read from the DB on this request. 401 without a valid token. */
  @Get('me')
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  private async signIn(user: AuthUser, method: string, res: Response): Promise<AuthResponse> {
    const pair = await this.tokens.issue(user.id, { method });
    setRefreshCookie(res, pair.refreshToken);
    return { token: pair.accessToken, expiresIn: pair.expiresIn, user };
  }
}

function readRefreshCookie(req: Request): string | undefined {
  const value: unknown = req.cookies?.[REFRESH_COOKIE];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
