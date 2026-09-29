import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessageChannel, MessageStatus } from './entities/message.entity';
import { isValidTwilioSignature } from './twilio-signature';

export const MESSAGING_PROVIDER = Symbol('MESSAGING_PROVIDER');
export const PROVIDER_TIMEOUT_MS = 15_000;

export interface OutboundMessage {
  channel: MessageChannel;
  /** E.164, e.g. "+971501234567". */
  to: string;
  body: string;
  statusCallbackUrl: string | null;
  /** WhatsApp only: send the approved template instead of free-form text (outside the 24h session). */
  template: { variables: Record<string, string> } | null;
}

export class ProviderError extends Error {
  constructor(message: string, readonly code: string | null = null) {
    super(message);
    this.name = 'ProviderError';
  }
}

/** The one seam to swap SMS/WhatsApp vendors (e.g. Meta Cloud API later). */
export interface MessagingProvider {
  isConfigured(channel: MessageChannel): boolean;
  /** Approved WhatsApp template id when one is configured, else null. */
  whatsappTemplateId(): string | null;
  /** Hands the message to the provider; resolves with its message id or throws ProviderError. */
  send(message: OutboundMessage): Promise<{ providerMessageId: string }>;
  canVerifyWebhooks(): boolean;
  verifyWebhook(url: string, params: Record<string, unknown>, signature: string | undefined): boolean;
}

/** Twilio error codes an officer can act on. Everything else falls back to Twilio's own message. */
const TWILIO_ERRORS: Record<string, string> = {
  '63016': 'WhatsApp needs an approved template: the debtor has not messaged in the last 24 hours, so free-form WhatsApp is not allowed. Ask an admin to configure TWILIO_WHATSAPP_CONTENT_SID, or send SMS.',
  '21211': 'The phone number is not valid for this channel',
  '21610': 'The recipient has unsubscribed (replied STOP) from this sender',
  '21608': 'Twilio trial account: the recipient number is not verified',
  '21612': 'Twilio cannot send to this number from the configured sender',
  '21408': 'Twilio is not permitted to send to this country (enable it in Geo Permissions)',
  '63003': 'The number is not a WhatsApp user',
  '63007': 'The configured WhatsApp sender is not registered with Twilio',
  '20003': 'Twilio authentication failed — check TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN',
};

export function describeTwilioError(code: string | number | null | undefined, fallback?: string | null): string {
  const key = code === null || code === undefined ? '' : String(code);
  return TWILIO_ERRORS[key] ?? fallback ?? (key ? `Provider error ${key}` : 'Provider error');
}

/** Twilio status → ours. accepted/queued/sending all mean "with Twilio, not yet sent". */
export function mapTwilioStatus(status: string | undefined): MessageStatus | null {
  switch ((status ?? '').toLowerCase()) {
    case 'accepted': case 'scheduled': case 'queued': case 'sending': return 'queued';
    case 'sent': return 'sent';
    case 'delivered': return 'delivered';
    case 'read': return 'read';
    case 'undelivered': return 'undelivered';
    case 'failed': case 'canceled': return 'failed';
    case 'received': case 'receiving': return 'received';
    default: return null;
  }
}

@Injectable()
export class TwilioMessagingProvider implements MessagingProvider {
  constructor(private config: ConfigService) {}

  private env(key: string): string {
    return (this.config.get<string>(key) ?? '').trim();
  }

  private sender(channel: MessageChannel): string {
    return this.env(channel === 'whatsapp' ? 'TWILIO_WHATSAPP_FROM' : 'TWILIO_SMS_FROM');
  }

  isConfigured(channel: MessageChannel): boolean {
    return Boolean(this.env('TWILIO_ACCOUNT_SID') && this.env('TWILIO_AUTH_TOKEN') && this.sender(channel));
  }

  whatsappTemplateId(): string | null {
    return this.env('TWILIO_WHATSAPP_CONTENT_SID') || null;
  }

  canVerifyWebhooks(): boolean {
    return Boolean(this.env('TWILIO_AUTH_TOKEN'));
  }

  verifyWebhook(url: string, params: Record<string, unknown>, signature: string | undefined): boolean {
    return isValidTwilioSignature(this.env('TWILIO_AUTH_TOKEN'), url, params, signature);
  }

  async send(message: OutboundMessage): Promise<{ providerMessageId: string }> {
    const sid = this.env('TWILIO_ACCOUNT_SID');
    const token = this.env('TWILIO_AUTH_TOKEN');
    const prefix = message.channel === 'whatsapp' ? 'whatsapp:' : '';
    const from = this.sender(message.channel).replace(/^whatsapp:/i, '');

    const form = new URLSearchParams({ To: `${prefix}${message.to}`, From: `${prefix}${from}` });
    const contentSid = this.whatsappTemplateId();
    if (message.channel === 'whatsapp' && message.template && contentSid) {
      form.set('ContentSid', contentSid);
      form.set('ContentVariables', JSON.stringify(message.template.variables));
    } else {
      form.set('Body', message.body);
    }
    if (message.statusCallbackUrl) form.set('StatusCallback', message.statusCallbackUrl);

    let res: Response;
    try {
      res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
    } catch (err) {
      const timedOut = (err as Error)?.name === 'TimeoutError' || (err as Error)?.name === 'AbortError';
      throw new ProviderError(timedOut ? 'Twilio did not respond within 15 seconds' : 'Could not reach Twilio', timedOut ? 'timeout' : 'network');
    }

    const data = (await res.json().catch(() => ({}))) as { sid?: string; code?: number | string; message?: string };
    if (!res.ok || !data.sid) {
      const code = data.code !== undefined ? String(data.code) : `http_${res.status}`;
      throw new ProviderError(describeTwilioError(data.code, data.message), code);
    }
    return { providerMessageId: data.sid };
  }
}
