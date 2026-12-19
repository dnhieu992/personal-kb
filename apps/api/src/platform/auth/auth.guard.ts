import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type AgentScope, SESSION_COOKIE } from '@pkb/contracts';
import type { Request, Response } from 'express';
import { ENV, Env } from '../config/config';
import { AGENT_SCOPE, type AgentRequest } from './agent.decorator';
import { bearerAgentToken, hasScope } from './agent-token';
import { AgentTokenService } from './agent-token.service';
import { IS_PUBLIC } from './public.decorator';
import { verifySession } from './session';

/**
 * Global guard (APP_GUARD): every route needs a valid session unless marked @Public().
 * Routes marked @AgentRoute(scope) take an agent token with that scope instead (never the session),
 * and every call to them is logged in agent_call.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(ENV) private readonly env: Env,
    private readonly agents: AgentTokenService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const req = ctx.switchToHttp().getRequest<Request & AgentRequest>();
    const scope = this.reflector.getAllAndOverride<AgentScope | undefined>(AGENT_SCOPE, targets);
    if (scope) return this.agent(req, ctx.switchToHttp().getResponse<Response>(), scope);
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const exp = verifySession(req.cookies?.[SESSION_COOKIE], this.env.SESSION_SECRET);
    if (!exp) throw new UnauthorizedException('Login required');
    (req as Request & { sessionExp?: number }).sessionExp = exp;
    return true;
  }

  private async agent(req: Request & AgentRequest, res: Response, scope: AgentScope): Promise<boolean> {
    const raw = bearerAgentToken(req.headers.authorization);
    const token = raw ? await this.agents.verify(raw) : null;
    if (!token) throw new UnauthorizedException('A valid agent token is required (Authorization: Bearer pkb_agt_…).');
    const started = Date.now();
    res.on('finish', () => {
      void this.agents.logCall({
        tokenId: token.id,
        tokenName: token.name,
        method: req.method,
        route: req.originalUrl.split('?')[0],
        status: res.statusCode,
        durationMs: Date.now() - started,
        at: new Date(started),
      });
    });
    if (!hasScope(token.scopes, scope)) throw new ForbiddenException(`This agent token lacks the ${scope} scope.`);
    req.agent = { tokenId: token.id, name: token.name };
    return true;
  }
}
