import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { AgentRoute } from './agent.decorator';
import { AuthGuard } from './auth.guard';
import { Public } from './public.decorator';
import { signSession } from './session';

const SECRET = 'x'.repeat(40);

class Routes {
  @AgentRoute('daytrading:write') agentWrite() {}
  @Public() open() {}
  normal() {}
}

function ctx(handler: keyof Routes, headers: Record<string, string> = {}, cookies: Record<string, string> = {}) {
  const res = Object.assign(new EventEmitter(), { statusCode: 200 });
  const req: any = { headers, cookies, method: 'POST', originalUrl: '/api/agent/daytrading/plans?x=1' };
  return {
    req,
    res,
    ctx: {
      getHandler: () => Routes.prototype[handler],
      getClass: () => Routes,
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    } as never,
  };
}

function guard(token: { id: string; name: string; scopes: string[] } | null) {
  const agents = { verify: vi.fn(async () => token), logCall: vi.fn(async () => undefined) };
  return { g: new AuthGuard(new Reflector(), { SESSION_SECRET: SECRET } as never, agents as never), agents };
}

describe('AuthGuard', () => {
  const TOKEN = `pkb_agt_${'a'.repeat(43)}`;

  it('an agent route takes a token with its scope, logs the call, and ignores the login session', async () => {
    const { g, agents } = guard({ id: 't1', name: 'studio-hq', scopes: ['daytrading:read', 'daytrading:write'] });
    const c = ctx('agentWrite', { authorization: `Bearer ${TOKEN}` });
    expect(await g.canActivate(c.ctx)).toBe(true);
    expect(c.req.agent).toEqual({ tokenId: 't1', name: 'studio-hq' });
    c.res.emit('finish');
    expect(agents.logCall).toHaveBeenCalledWith(expect.objectContaining({ tokenName: 'studio-hq', method: 'POST', route: '/api/agent/daytrading/plans', status: 200 }));

    const session = ctx('agentWrite', {}, { pkb_session: signSession(Date.now() + 60_000, SECRET) });
    await expect(g.canActivate(session.ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('a token without the scope is refused (and still logged); an unknown token is refused', async () => {
    const { g, agents } = guard({ id: 't1', name: 'reader', scopes: ['daytrading:read'] });
    const c = ctx('agentWrite', { authorization: `Bearer ${TOKEN}` });
    await expect(g.canActivate(c.ctx)).rejects.toThrow(ForbiddenException);
    c.res.statusCode = 403;
    c.res.emit('finish');
    expect(agents.logCall).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
    await expect(guard(null).g.canActivate(ctx('agentWrite', { authorization: `Bearer ${TOKEN}` }).ctx)).rejects.toThrow(UnauthorizedException);
  });

  it('an agent token does not open ordinary routes; public routes stay open', async () => {
    const { g } = guard({ id: 't1', name: 'x', scopes: ['daytrading:read', 'daytrading:write', 'daytrading:trade'] });
    await expect(g.canActivate(ctx('normal', { authorization: `Bearer ${TOKEN}` }).ctx)).rejects.toThrow(UnauthorizedException);
    expect(await g.canActivate(ctx('open').ctx)).toBe(true);
  });
});
