import { ConflictException, ForbiddenException } from '@nestjs/common';
import { HrService } from './hr.service';

const makeService = (leave: Record<string, unknown>) => {
  const leaveRepo = { findOne: jest.fn().mockResolvedValue(leave), update: jest.fn().mockResolvedValue({ affected: 0 }) };
  const service = Object.create(HrService.prototype) as HrService;
  Object.assign(service, { leaveRepo });
  return { service, leaveRepo };
};

describe('HrService.approveLeave', () => {
  it('refuses a manager deciding their own request', async () => {
    const { service, leaveRepo } = makeService({ id: 'l1', userId: 'm1', status: 'pending' });
    await expect(service.approveLeave('l1', 'm1', true)).rejects.toBeInstanceOf(ForbiddenException);
    expect(leaveRepo.update).not.toHaveBeenCalled();
  });

  it('refuses when another decision already claimed the request', async () => {
    const { service } = makeService({ id: 'l1', userId: 'u1', status: 'pending' });
    await expect(service.approveLeave('l1', 'm1', false)).rejects.toBeInstanceOf(ConflictException);
  });
});
