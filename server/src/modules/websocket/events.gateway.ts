import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { SkipThrottle } from '@nestjs/throttler';

const wsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:3000')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

// The global ThrottlerGuard is HTTP-only (it reads req/res via switchToHttp); applied to socket
// messages it would fail or key every client as one tracker. Sockets are JWT-authenticated at
// handshake (unauthenticated sockets are dropped immediately in handleConnection).
@SkipThrottle()
@WebSocketGateway({
  cors: {
    origin: wsOrigins,
    credentials: true,
  },
  namespace: '/ws',
})
export class EventsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(EventsGateway.name);
  private connectedUsers = new Map<string, string>(); // socketId -> userId

  constructor(private readonly jwtService: JwtService) {}

  handleConnection(client: Socket) {
    const token =
      (client.handshake.auth?.token as string | undefined) ||
      (client.handshake.headers?.authorization as string | undefined)?.replace('Bearer ', '');

    if (!token) {
      this.logger.warn(`Socket ${client.id} rejected — no token`);
      client.disconnect(true);
      return;
    }

    try {
      const payload = this.jwtService.verify<{ sub: string }>(token);
      const userId = payload.sub;
      this.connectedUsers.set(client.id, userId);
      client.join(`user:${userId}`);
      client.join('all');
      this.logger.log(`User ${userId} connected on socket ${client.id}`);
      this.server.emit('user:online', { userId });
    } catch {
      this.logger.warn(`Socket ${client.id} rejected — invalid token`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    const userId = this.connectedUsers.get(client.id);
    this.connectedUsers.delete(client.id);
    if (userId) {
      this.logger.log(`User ${userId} disconnected`);
      this.server.emit('user:offline', { userId });
    }
  }

  @SubscribeMessage('auth')
  handleAuth(@ConnectedSocket() client: Socket) {
    // Authentication is done in handleConnection — nothing to do here.
    // The userId is already stored from the verified JWT.
    const userId = this.connectedUsers.get(client.id);
    if (userId) {
      this.logger.log(`Re-auth ping from user ${userId} on socket ${client.id}`);
    }
  }

  // --- Emission methods (called by services) ---

  emitNotification(recipientId: string, notification: unknown) {
    if (recipientId === 'all') {
      this.server.to('all').emit('notification:new', notification);
    } else {
      this.server.to(`user:${recipientId}`).emit('notification:new', notification);
    }
  }

  emitCaseUpdate(caseId: string, data: {
    crmStatus: string;
    subStatus: string;
    officerId: string;
    officerName: string;
  }) {
    this.server.to('all').emit('case:updated', { caseId, ...data });
  }

  emitPaymentLogged(data: {
    caseId: string;
    amount: number;
    currency: string;
    officerName: string;
  }) {
    this.server.to('all').emit('payment:logged', data);
  }

  emitPtpReminder(officerId: string, data: {
    caseId: string;
    debtorName: string;
    promisedAmount: number;
    promisedDate: string;
  }) {
    this.server.to(`user:${officerId}`).emit('ptp:reminder', data);
  }

  getOnlineUserIds(): string[] {
    return Array.from(new Set(this.connectedUsers.values()));
  }
}
