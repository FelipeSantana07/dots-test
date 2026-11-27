import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Prisma } from '../../generated/prisma/client.js';

interface ErrorBody {
  statusCode: number;
  error: string;
  message: string;
  errors?: unknown;
  requestId: string;
}

/**
 * S20 - Tratamento central de erros.
 * - Erros conhecidos (HttpException) mantem status e mensagem.
 * - Erros do Prisma viram respostas genericas (sem nome de tabela/coluna).
 * - Qualquer outro erro vira 500 com mensagem generica. O detalhe (stack)
 *   vai SOMENTE para o log, junto do requestId para correlacionar.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest>();

    const body = this.toBody(exception, request.id);

    if (body.statusCode >= 500) {
      this.logger.error(
        `[${request.id}] ${request.method} ${request.url}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    void reply.status(body.statusCode).send(body);
  }

  private toBody(exception: unknown, requestId: string): ErrorBody {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const payload =
        typeof response === 'string' ? { message: response } : response;
      const { message, errors } = payload as {
        message?: string | string[];
        errors?: unknown;
      };
      return {
        statusCode: status,
        error: HttpStatus[status] ?? 'Error',
        message: Array.isArray(message)
          ? message.join(', ')
          : (message ?? exception.message),
        ...(errors ? { errors } : {}),
        requestId,
      };
    }

    // Erros vindos do Fastify (ex.: body grande demais -> 413, JSON malformado -> 400)
    if (isFastifyError(exception)) {
      const status = exception.statusCode;
      return {
        statusCode: status,
        error: HttpStatus[status] ?? 'Error',
        message:
          status === 413
            ? 'Corpo da requisicao muito grande'
            : 'Requisicao invalida',
        requestId,
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        return {
          statusCode: 409,
          error: 'CONFLICT',
          message: 'Recurso ja existe',
          requestId,
        };
      }
      if (exception.code === 'P2025') {
        return {
          statusCode: 404,
          error: 'NOT_FOUND',
          message: 'Recurso nao encontrado',
          requestId,
        };
      }
    }

    return {
      statusCode: 500,
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Erro interno',
      requestId,
    };
  }
}

function isFastifyError(
  error: unknown,
): error is { statusCode: number; code: string } {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { statusCode?: unknown; code?: unknown };
  return (
    typeof candidate.statusCode === 'number' &&
    candidate.statusCode >= 400 &&
    candidate.statusCode < 500 &&
    typeof candidate.code === 'string' &&
    candidate.code.startsWith('FST_')
  );
}
