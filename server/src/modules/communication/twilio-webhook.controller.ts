import { Body, Controller, Headers, HttpCode, Post, Req, Header } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { MessagingService } from './messaging.service';

/**
 * Public Twilio callback (no JWT): delivery status updates and inbound SMS/WhatsApp.
 * Authenticity comes from the X-Twilio-Signature HMAC, checked before anything is read or stored.
 * Throttling is skipped because Twilio sends bursts of callbacks from shared IPs; a forged request
 * costs one HMAC and is rejected with 403.
 */
@ApiExcludeController()
@SkipThrottle()
@Controller('api/communication/webhooks')
export class TwilioWebhookController {
  constructor(private messaging: MessagingService) {}

  @Post('twilio')
  @HttpCode(200)
  @Header('Content-Type', 'text/xml')
  async twilio(
    // Plain object type on purpose: the global ValidationPipe skips it, Twilio's field set is open-ended.
    @Body() params: Record<string, string>,
    @Headers('x-twilio-signature') signature: string | undefined,
    @Req() req: Request,
  ): Promise<string> {
    await this.messaging.handleTwilioWebhook(
      this.messaging.webhookUrl(req.originalUrl), params ?? {}, signature,
    );
    return '<Response></Response>'; // empty TwiML: no auto-reply
  }
}
