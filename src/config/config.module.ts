import { Global, Module } from '@nestjs/common';
import { loadEnvFile, validateEnv, type Env } from './env.js';

export const ENV = Symbol('ENV');

@Global()
@Module({
  providers: [
    {
      provide: ENV,
      useFactory: (): Env => {
        loadEnvFile();
        return validateEnv(process.env);
      },
    },
  ],
  exports: [ENV],
})
export class ConfigModule {}
