import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

export interface AuditEntry {
  action: string;
  actorId?: string | null;
  targetType?: string;
  targetId?: string;
  /** Somente dados NAO sensiveis: nunca senha, token, hash ou documento. */
  metadata?: Record<string, string | number | boolean | null>;
  ip?: string;
}

/**
 * S22 - Trilha de auditoria de eventos de seguranca e acoes administrativas.
 * Falhar ao gravar auditoria nao derruba a requisicao, mas gera log de erro.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          action: entry.action,
          actorId: entry.actorId ?? null,
          targetType: entry.targetType ?? null,
          targetId: entry.targetId ?? null,
          metadata: JSON.stringify(entry.metadata ?? {}),
          ip: entry.ip ?? null,
        },
      });
    } catch (error) {
      this.logger.error(`Falha ao gravar auditoria: ${entry.action}`, error);
    }
  }
}
