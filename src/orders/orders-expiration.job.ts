import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { OrdersService } from './orders.service.js';

/**
 * S17 - job que expira pedidos pendentes a cada minuto.
 * Com varias instancias da API, isto deve virar um job unico (fila/cron),
 * mas a operacao ja e segura para rodar em paralelo (cancelAndRestock e atomico).
 */
@Injectable()
export class OrdersExpirationJob
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(OrdersExpirationJob.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly orders: OrdersService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap() {
    if (this.env.NODE_ENV === 'test') return; // nos testes o metodo e chamado direto
    this.timer = setInterval(() => void this.run(), 60_000);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  private async run() {
    try {
      const count = await this.orders.expirePendingOrders();
      if (count > 0) this.logger.log(`${count} pedido(s) expirado(s)`);
    } catch (error) {
      this.logger.error('Falha ao expirar pedidos', error);
    }
  }
}
