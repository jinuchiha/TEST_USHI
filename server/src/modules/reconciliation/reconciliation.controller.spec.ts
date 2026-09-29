import { BadRequestException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationService } from './reconciliation.service';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import { Role } from '../../common/enums';

const user = { id: 'f1', role: Role.FINANCE, name: 'Fatima' };

function setup() {
  const service = { uploadStatement: jest.fn(async () => ({ statement: { id: 's1' } })) };
  return { service, controller: new ReconciliationController(service as unknown as ReconciliationService) };
}

describe('ReconciliationController', () => {
  const reflector = new Reflector();
  const roles = (handler: keyof ReconciliationController) =>
    reflector.getAllAndOverride<Role[]>(ROLES_KEY, [ReconciliationController.prototype[handler], ReconciliationController]);

  it('opens review endpoints to Finance, Admin, Manager and CEO', () => {
    for (const h of ['upload', 'list', 'get', 'ignore'] as const) {
      expect(roles(h)).toEqual([Role.FINANCE, Role.ADMIN, Role.MANAGER, Role.CEO]);
    }
  });

  it('keeps confirming (which moves loan balances) to Finance only', () => {
    expect(roles('confirm')).toEqual([Role.FINANCE]);
    expect(roles('confirmAuto')).toEqual([Role.FINANCE]);
  });

  it('rejects a missing file and a non-CSV file before parsing', async () => {
    const { controller, service } = setup();
    await expect(controller.upload(undefined as never, '', user)).rejects.toThrow(BadRequestException);
    await expect(controller.upload({ originalname: 'statement.xlsx', buffer: Buffer.from('') } as Express.Multer.File, '', user))
      .rejects.toThrow('.csv');
    expect(service.uploadStatement).not.toHaveBeenCalled();
  });

  it('passes the parsed mapping override through', async () => {
    const { controller, service } = setup();
    const file = { originalname: 'sep.csv', buffer: Buffer.from('a') } as Express.Multer.File;
    await controller.upload(file, JSON.stringify({ amount: 'Money' }), user);
    expect(service.uploadStatement).toHaveBeenCalledWith(file, { amount: 'Money' }, user);
  });
});
