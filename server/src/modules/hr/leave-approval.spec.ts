import { ConflictException, ForbiddenException } from '@nestjs/common';
import { HrService } from './hr.service';

const makeService = (leave: Record<string, unknown>) => {
  const leaveRepo = { findOne: jest.fn().mockResolvedValue(leave), save: jest.fn(async (l: unknown) => l) };
  const service = Object.create(HrService.prototype) as HrService;
  Object.assign(service, { leaveRepo });
  return { service, leaveRepo };
};

describe('HrService.approveLeave', () => {
  it('refuses a manager deciding their own request', async () => {
    const { service, leaveRepo } = makeService({ id: 'l1', userId: 'm1', status: 'pending' });
    await expect(service.approveLeave('l1', 'm1', true)).rejects.toBeInstanceOf(ForbiddenException);
    expect(leaveRepo.save).not.toHaveBeenCalled();
  });

  it('refuses a request that was already decided', async () => {
    const { service } = makeService({ id: 'l1', userId: 'u1', status: 'approved' });
    await expect(service.approveLeave('l1', 'm1', false)).rejects.toBeInstanceOf(ConflictException);
  });
});
