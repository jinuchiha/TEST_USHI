import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ProductivityService } from './productivity.service';
import { Role } from '../../common/enums';

const makeService = (task: Record<string, unknown> | null) => {
  const taskRepo = { findOne: jest.fn().mockResolvedValue(task), save: jest.fn(async (t: unknown) => t) };
  const service = new ProductivityService(taskRepo as never, {} as never, {} as never, {} as never, {} as never);
  return { service, taskRepo };
};

describe('ProductivityService.updateTaskStatus', () => {
  it('rejects a status outside the allowed list', async () => {
    const { service } = makeService({ id: 't1', officerId: 'u1' });
    await expect(service.updateTaskStatus('t1', 'deleted', 'u1', Role.OFFICER)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('answers not found for an unknown task', async () => {
    const { service } = makeService(null);
    await expect(service.updateTaskStatus('t1', 'completed', 'u1', Role.OFFICER)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses an officer changing another officer\'s task', async () => {
    const { service, taskRepo } = makeService({ id: 't1', officerId: 'u2' });
    await expect(service.updateTaskStatus('t1', 'completed', 'u1', Role.OFFICER)).rejects.toBeInstanceOf(ForbiddenException);
    expect(taskRepo.save).not.toHaveBeenCalled();
  });

  it('lets the owner complete a task and clears completedAt on reopen', async () => {
    const { service } = makeService({ id: 't1', officerId: 'u1', completedAt: null });
    const done = await service.updateTaskStatus('t1', 'completed', 'u1', Role.OFFICER);
    expect(done.completedAt).toBeInstanceOf(Date);
    const reopened = await service.updateTaskStatus('t1', 'in_progress', 'u1', Role.OFFICER);
    expect(reopened.completedAt).toBeNull();
  });
});
