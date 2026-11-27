import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiZodBody } from '../common/openapi.js';
import { Throttle } from '@nestjs/throttler';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  type ChangePasswordInput,
  changePasswordSchema,
  type LoginInput,
  loginSchema,
  type RefreshInput,
  refreshSchema,
  type RegisterInput,
  registerSchema,
  type UpdateMeInput,
  updateMeSchema,
} from './auth.schemas.js';
import { AuthService } from './auth.service.js';
import type { AuthUser } from './auth.types.js';
import { ClientIp, CurrentUser, Public } from './decorators.js';

/** S03 - limite bem mais restrito nas rotas sensiveis a brute force */
const STRICT_LIMIT = { default: { limit: 5, ttl: 60_000 } };

@ApiTags('auth')
@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle(STRICT_LIMIT)
  @ApiZodBody(registerSchema)
  @Post('auth/register')
  @HttpCode(202)
  register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
    @ClientIp() ip: string,
  ) {
    return this.auth.register(body, ip);
  }

  @Public()
  @Throttle(STRICT_LIMIT)
  @ApiZodBody(loginSchema)
  @Post('auth/login')
  @HttpCode(200)
  login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @ClientIp() ip: string,
  ) {
    return this.auth.login(body, ip);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiZodBody(refreshSchema)
  @Post('auth/refresh')
  @HttpCode(200)
  refresh(
    @Body(new ZodValidationPipe(refreshSchema)) body: RefreshInput,
    @ClientIp() ip: string,
  ) {
    return this.auth.refresh(body.refreshToken, ip);
  }

  @ApiZodBody(refreshSchema)
  @Post('auth/logout')
  @HttpCode(204)
  async logout(
    @Body(new ZodValidationPipe(refreshSchema)) body: RefreshInput,
    @CurrentUser() user: AuthUser,
    @ClientIp() ip: string,
  ) {
    await this.auth.logout(body.refreshToken, user.sub, ip);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.getMe(user.sub);
  }

  @ApiZodBody(updateMeSchema)
  @Patch('me')
  updateMe(
    @Body(new ZodValidationPipe(updateMeSchema)) body: UpdateMeInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.auth.updateMe(user.sub, body);
  }

  @Throttle(STRICT_LIMIT)
  @ApiZodBody(changePasswordSchema)
  @Post('me/password')
  @HttpCode(204)
  async changePassword(
    @Body(new ZodValidationPipe(changePasswordSchema))
    body: ChangePasswordInput,
    @CurrentUser() user: AuthUser,
    @ClientIp() ip: string,
  ) {
    await this.auth.changePassword(user.sub, body, ip);
  }
}
