import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ActionsController, ActionsVerifyController } from './actions.controller';
import { ActionsService, Actor } from './actions.service';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import { Role } from '../../common/enums';
import { LogPaymentDto } from './dto/log-payment.dto';

const officer: Actor = { id: 'o1', role: Role.OFFICER, name: 'Aleena' };
const finance: Actor = { id: 'f1', role: Role.FINANCE, name: 'Fatima' };
const payment: LogPaymentDto = { amountPaid: 100, paymentType: 'Installment', confirmationMethod: 'Slip' };

function setup(denied = false) {
  const service = {
    assertCaseAccess: jest.fn(async () => {
      if (denied) throw new ForbiddenException('This case is not assigned to you');
      return {};
    }),
    findByCaseId: jest.fn(async () => []),
    createAction: jest.fn(async () => ({ id: 'a1' })),
    logPayment: jest.fn(async () => ({ id: 'a2' })),
    verifyPayment: jest.fn(async () => ({ action: { id: 'a2' }, loanBalance: 900, alreadyVerified: false })),
  };
  const svc = service as unknown as ActionsService;
  return { service, controller: new ActionsController(svc), verify: new ActionsVerifyController(svc) };
}

describe('ActionsController ownership', () => {
  it('checks read access before listing a case history', async () => {
    const { controller, service } = setup();
    await controller.findAll('c1', officer);
    expect(service.assertCaseAccess).toHaveBeenCalledWith('c1', officer, 'read');
    expect(service.findByCaseId).toHaveBeenCalledWith('c1');
  });

  it('403s and lists nothing for a case the officer does not own', async () => {
    const { controller, service } = setup(true);
    await expect(controller.findAll('c1', officer)).rejects.toThrow(ForbiddenException);
    expect(service.findByCaseId).not.toHaveBeenCalled();
  });

  it('checks write access before creating an action', async () => {
    const { controller, service } = setup(true);
    await expect(controller.create('c1', { type: 'Email Notice' }, officer)).rejects.toThrow(ForbiddenException);
    expect(service.assertCaseAccess).toHaveBeenCalledWith('c1', officer, 'write');
    expect(service.createAction).not.toHaveBeenCalled();
  });

  it('checks write access before logging a payment', async () => {
    const { controller, service } = setup(true);
    await expect(controller.logPayment('c1', payment, officer)).rejects.toThrow(ForbiddenException);
    expect(service.logPayment).not.toHaveBeenCalled();
  });

  it('passes the full actor to logPayment when allowed', async () => {
    const { controller, service } = setup();
    await controller.logPayment('c1', payment, officer, { receipt: [{ filename: 'r.pdf' } as Express.Multer.File] });
    expect(service.logPayment).toHaveBeenCalledWith('c1', payment, officer, 'r.pdf', undefined);
  });

  it('returns the updated loan balance from verify-payment', async () => {
    const { verify, service } = setup();
    await expect(verify.verifyPayment('a2', finance)).resolves.toEqual({
      data: { action: { id: 'a2' }, loanBalance: 900, alreadyVerified: false },
    });
    expect(service.verifyPayment).toHaveBeenCalledWith('a2', finance, { via: 'verify-endpoint' });
  });

  it('keeps Finance out of logging payments and only Finance on verify', () => {
    const reflector = new Reflector();
    expect(reflector.get(ROLES_KEY, ActionsController.prototype.logPayment)).not.toContain(Role.FINANCE);
    expect(reflector.get(ROLES_KEY, ActionsVerifyController.prototype.verifyPayment)).toEqual([Role.FINANCE]);
  });
});
