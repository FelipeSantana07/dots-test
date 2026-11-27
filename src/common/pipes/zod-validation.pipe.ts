import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/**
 * S09 - Validacao de entrada.
 * Os schemas usam z.strictObject: qualquer campo nao previsto (ex.: "role": "MASTER")
 * faz a requisicao falhar com 400, bloqueando mass assignment.
 * O valor retornado e o objeto JA PARSEADO, entao o controller nunca recebe lixo.
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        message: 'Dados invalidos',
        errors: result.error.issues.map((issue) => ({
          field: issue.path.join('.') || null,
          message: issue.message,
        })),
      });
    }
    return result.data;
  }
}
