import { HttpException } from '@nestjs/common';

/**
 * Uygulama hatalarını bununla fırlat:
 *   throw new ApiException(409, 'LISTING_STATE_CONFLICT', 'İlan bu durumda değiştirilemez');
 * `code` sabit ve makine tarafından okunur; `message` kullanıcıya gösterilir.
 */
export class ApiException extends HttpException {
  constructor(
    status: number,
    public readonly code: string,
    message: string,
    public readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message, status);
  }
}
