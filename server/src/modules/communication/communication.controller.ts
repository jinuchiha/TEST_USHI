import { Controller, Get, Post, Body, Query, Req, UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CommunicationService } from './communication.service';
import { Actor, MessagingService, RequestMeta } from './messaging.service';
import { LegacySendDto, SendBulkDto, SendMessageDto } from './dto/send-message.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Role } from '../../common/enums';

export const requestMeta = (req: Request): RequestMeta => ({
  ip: req.ip ?? null,
  userAgent: (req.headers['user-agent'] as string | undefined) ?? null,
});

@ApiTags('Communication')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/communication')
export class CommunicationController {
  constructor(
    private commService: CommunicationService,
    private messaging: MessagingService,
  ) {}

  @Get('templates')
  @ApiOperation({ summary: 'Get email templates' })
  getTemplates() {
    return { data: this.commService.getTemplates() };
  }

  @Post('render-template')
  @ApiOperation({ summary: 'Render template with variables' })
  renderTemplate(@Body() body: { templateId: string; variables: Record<string, string> }) {
    const template = this.commService.getTemplateById(body.templateId);
    if (!template) return { error: 'Template not found' };
    const rendered = this.commService.renderTemplate(template, body.variables ?? {});
    return { data: rendered };
  }

  @Post('send/email')
  @ApiOperation({ summary: 'Send email to debtor (no email provider yet: always 503)' })
  sendEmail() {
    return this.commService.sendEmail();
  }

  @Post('send')
  @ApiOperation({ summary: 'Send an SMS or WhatsApp message to a debtor on a case (compliance-guarded)' })
  async send(@Body() dto: SendMessageDto, @CurrentUser() user: Actor, @Req() req: Request) {
    return { data: await this.messaging.send(user, dto, requestMeta(req)) };
  }

  @Post('send/bulk')
  @UseGuards(RolesGuard)
  @Roles(Role.MANAGER, Role.ADMIN, Role.CEO)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Send one SMS/WhatsApp per case (max 200), guarded per case' })
  async sendBulk(@Body() dto: SendBulkDto, @CurrentUser() user: Actor, @Req() req: Request) {
    return { data: await this.messaging.sendBulk(user, dto, requestMeta(req)) };
  }

  /** Compatibility alias for POST send with channel sms. */
  @Post('send/sms')
  @ApiOperation({ summary: 'Send SMS to debtor (alias of POST send)' })
  async sendSms(@Body() dto: LegacySendDto, @CurrentUser() user: Actor, @Req() req: Request) {
    return { data: await this.messaging.send(user, { ...dto, channel: 'sms' }, requestMeta(req)) };
  }

  /** Compatibility alias for POST send with channel whatsapp. */
  @Post('send/whatsapp')
  @ApiOperation({ summary: 'Send WhatsApp message (alias of POST send)' })
  async sendWhatsApp(@Body() dto: LegacySendDto, @CurrentUser() user: Actor, @Req() req: Request) {
    return { data: await this.messaging.send(user, { ...dto, channel: 'whatsapp' }, requestMeta(req)) };
  }

  @Get('messages')
  @ApiOperation({ summary: 'SMS/WhatsApp history of a case, newest first' })
  async messages(@Query('caseId', new ParseUUIDPipe()) caseId: string, @CurrentUser() user: Actor) {
    return { data: await this.messaging.history(user, caseId) };
  }

  @Post('log-call')
  @ApiOperation({ summary: 'Log a phone call' })
  async logCall(
    @Body() body: { phoneNumber: string; caseId: string; duration?: number; outcome?: string },
    @CurrentUser('id') userId: string,
  ) {
    await this.commService.logCall(body.phoneNumber, body.caseId, userId, body.duration, body.outcome);
    return { message: 'Call logged' };
  }

  @Post('ai/formal-note')
  @ApiOperation({ summary: 'AI: Generate formal note from short input' })
  generateNote(@Body() body: {
    shortNote: string;
    debtorName: string;
    crmStatus: string;
    balance: number;
    currency: string;
  }) {
    const note = this.commService.generateFormalNote(body.shortNote, body);
    return { data: { formalNote: note } };
  }

  @Post('ai/contact-strategy')
  @ApiOperation({ summary: 'AI: Suggest best contact strategy' })
  suggestStrategy(@Body() body: any) {
    const strategy = this.commService.suggestContactStrategy(body);
    return { data: strategy };
  }
}
