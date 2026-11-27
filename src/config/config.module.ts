import { Global, Module } from '@nestjs/common';
import { getEnv, type Env } from './env.js';

export const ENV = Symbol('ENV');

@Global()
@Module({
  providers: [{ provide: ENV, useFactory: (): Env => getEnv() }],
  exports: [ENV],
})
export class ConfigModule {}
