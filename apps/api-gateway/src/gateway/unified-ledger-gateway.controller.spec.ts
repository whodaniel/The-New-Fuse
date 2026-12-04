import { HttpStatus } from '@nestjs/common';
import { UnifiedLedgerGatewayController } from './unified-ledger-gateway.controller';

describe('UnifiedLedgerGatewayController', () => {
  const proxyService = {
    proxyRequest: jest.fn(),
  };

  const makeRes = () => {
    const res = {
      status: jest.fn(),
      json: jest.fn(),
      send: jest.fn(),
    };
    (res.status as jest.Mock).mockReturnValue(res);
    return res as any;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('proxies /api/unified-ledger/records to api service', async () => {
    proxyService.proxyRequest.mockResolvedValueOnce({
      status: 200,
      data: [{ id: 'rec_1', kind: 'task' }],
    });

    const controller = new UnifiedLedgerGatewayController(proxyService as any);
    const req = {
      originalUrl: '/api/unified-ledger/records?kind=task',
      url: '/api/unified-ledger/records?kind=task',
      method: 'GET',
    } as any;
    const res = makeRes();

    await controller.proxyUnifiedLedgerRequest(req, res, undefined, { kind: 'task' }, {});

    expect(proxyService.proxyRequest).toHaveBeenCalledWith(
      'api',
      '/api/unified-ledger/records',
      'GET',
      {},
      undefined,
      { kind: 'task' }
    );
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith([{ id: 'rec_1', kind: 'task' }]);
  });

  it('proxies /api/v1/unified-ledger/* mutations and preserves query/body', async () => {
    proxyService.proxyRequest.mockResolvedValueOnce({
      status: 201,
      data: { id: 'rec_2' },
    });

    const controller = new UnifiedLedgerGatewayController(proxyService as any);
    const body = { kind: 'task', title: 'Audit' };
    const req = {
      originalUrl: '/api/v1/unified-ledger/records',
      url: '/api/v1/unified-ledger/records',
      method: 'POST',
    } as any;
    const res = makeRes();

    await controller.proxyUnifiedLedgerRequest(req, res, body, {}, { authorization: 'Bearer x' });

    expect(proxyService.proxyRequest).toHaveBeenCalledWith(
      'api',
      '/api/unified-ledger/records',
      'POST',
      { authorization: 'Bearer x' },
      body,
      {}
    );
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({ id: 'rec_2' });
  });

  it('normalizes rewritten bare /unified-ledger/records paths', async () => {
    proxyService.proxyRequest.mockResolvedValueOnce({
      status: 401,
      data: { message: 'Unauthorized' },
    });

    const controller = new UnifiedLedgerGatewayController(proxyService as any);
    const req = {
      originalUrl: '/unified-ledger/records?kind=task',
      url: '/api/unified-ledger/records?kind=task',
      method: 'GET',
    } as any;
    const res = makeRes();

    await controller.proxyUnifiedLedgerRequest(req, res, undefined, { kind: 'task' }, {});

    expect(proxyService.proxyRequest).toHaveBeenCalledWith(
      'api',
      '/api/unified-ledger/records',
      'GET',
      {},
      undefined,
      { kind: 'task' }
    );
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ message: 'Unauthorized' });
  });

  it('returns 502 Bad Gateway when upstream transport fails', async () => {
    proxyService.proxyRequest.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    const controller = new UnifiedLedgerGatewayController(proxyService as any);
    const req = {
      originalUrl: '/api/unified-ledger/records',
      url: '/api/unified-ledger/records',
      method: 'GET',
    } as any;
    const res = makeRes();

    await controller.proxyUnifiedLedgerRequest(req, res, undefined, {}, {});

    expect(res.status).toHaveBeenCalledWith(HttpStatus.BAD_GATEWAY);
    expect(res.json).toHaveBeenCalledWith({
      message: 'Unified ledger service unavailable',
      error: 'connect ECONNREFUSED',
    });
  });
});
