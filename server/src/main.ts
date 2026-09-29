// Sentry must initialise before Nest/express/pg are loaded — keep this the first import.
import './observability/instrument';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
// cookie-parser is CommonJS (module.exports = fn) and esModuleInterop is off, hence import *.
import * as cookieParser from 'cookie-parser';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // The API is reached through a local ngrok/cloudflared tunnel, so every socket peer is
  // 127.0.0.1. Trusting the proxy makes req.ip the real client IP (from X-Forwarded-For),
  // which is what the ThrottlerGuard keys on — otherwise all users share one rate-limit bucket.
  // Default 'loopback': X-Forwarded-For is only honoured when the peer is the local tunnel
  // agent, so a client hitting the port directly cannot spoof its IP. Caveat: if the tunnel
  // runs elsewhere (other container/host) set TRUST_PROXY to its hop count or subnet, and
  // never expose the port publicly with TRUST_PROXY=true — clients could then forge XFF.
  app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

  // Reads the httpOnly refresh-token cookie on /api/auth/refresh and /api/auth/logout.
  app.use(cookieParser());

  const configService = app.get(ConfigService);

  if (configService.get('DB_SYNC') === 'true' && process.env.NODE_ENV === 'production') {
    throw new Error('DB_SYNC must not be true in production');
  }

  app.use(helmet());

  // CORS — allow configured origins; in production only the listed domains are allowed
  const isProduction = process.env.NODE_ENV === 'production';
  const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:3000,http://localhost:4173,http://localhost:5174')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean);

  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      if (!origin) return callback(null, false);
      if (corsOrigins.includes(origin)) return callback(null, true);
      if (!isProduction && origin.startsWith('http://localhost')) return callback(null, true);
      callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'X-Requested-With', 'ngrok-skip-browser-warning'],
    exposedHeaders: ['Content-Disposition'],
    maxAge: 3600,
  });

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('Debt Recovery CRM API')
      .setDescription('Backend API for the Debt Recovery CRM system')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`Server running on http://localhost:${port}`);
}

/** TRUST_PROXY: 'false' | 'true' | hop count ('1') | Express preset/subnets ('loopback'). */
function parseTrustProxy(raw: string | undefined): boolean | number | string {
  const value = (raw ?? '').trim();
  if (!value) return 'loopback';
  if (value === 'false') return false;
  if (value === 'true') return true;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

bootstrap();
