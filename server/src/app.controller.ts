import { Controller, Get, UseGuards, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';

// Health/readiness probes are polled by uptime monitors and the tunnel from a single IP;
// throttling them would report the API as down under normal load.
// /health and /ready are PUBLIC: Docker HEALTHCHECK, k8s probes and uptime monitors send no token.
// They expose no business data. /health/hr reveals attendance counts, so it stays JWT-guarded.
@SkipThrottle()
@ApiTags('Health')
@Controller('api')
export class AppController {
  constructor(@InjectDataSource() private dataSource: DataSource) {}

  @Get('health')
  @ApiOperation({ summary: 'Health check' })
  async health() {
    const dbOk = this.dataSource.isInitialized;
    let dbLatency = -1;

    if (dbOk) {
      const start = Date.now();
      await this.dataSource.query('SELECT 1');
      dbLatency = Date.now() - start;
    }

    return {
      status: dbOk ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      services: {
        database: { status: dbOk ? 'connected' : 'disconnected', latencyMs: dbLatency },
      },
    };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe for Kubernetes' })
  async ready() {
    const dbOk = this.dataSource.isInitialized;
    if (!dbOk) {
      throw new ServiceUnavailableException('Database not ready');
    }
    return { status: 'ready' };
  }

  @Get('health/hr')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'HR module health check' })
  async hrHealth() {
    const dbOk = this.dataSource.isInitialized;
    let attendanceTableOk = false;
    let leaveTableOk = false;
    let todayRecords = 0;

    if (dbOk) {
      try {
        const today = new Date().toISOString().split('T')[0];
        const attResult = await this.dataSource.query(`SELECT COUNT(*) as count FROM attendance WHERE date = $1`, [today]);
        todayRecords = parseInt(attResult[0]?.count || '0', 10);
        attendanceTableOk = true;
      } catch { attendanceTableOk = false; }

      try {
        await this.dataSource.query(`SELECT 1 FROM leave_requests LIMIT 1`);
        leaveTableOk = true;
      } catch { leaveTableOk = false; }
    }

    return {
      status: attendanceTableOk && leaveTableOk ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      modules: {
        attendance: { status: attendanceTableOk ? 'ok' : 'error', todayRecords },
        leave: { status: leaveTableOk ? 'ok' : 'error' },
      },
      alerts: todayRecords === 0 ? ['No attendance records for today — scheduler may not have run'] : [],
    };
  }
}
