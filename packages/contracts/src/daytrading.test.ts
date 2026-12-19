import { describe, expect, it } from 'vitest';
import { DtAgentPlans, DtOrderQuery, DtPageQuery, DtSymbol } from './daytrading';
import { AgentTokenInput } from './agent';

const plan = { symbol: 'ETHUSDT', entry: 1541, take_profit: 1608, stop_loss: 1509, confidence: 'medium', risk: 'risk', rationale: 'retest' };

describe('day trading contracts', () => {
  it('normalises a Binance USDT pair', () => {
    expect(DtSymbol.parse(' ethusdt ')).toBe('ETHUSDT');
    expect(DtSymbol.safeParse('ETHBTC').success).toBe(false);
  });

  it('an agent plan needs a risk level and a known confidence', () => {
    expect(DtAgentPlans.safeParse({ overview: 'x', model: 'm', plans: [plan] }).success).toBe(true);
    expect(DtAgentPlans.safeParse({ overview: 'x', model: 'm', plans: [{ ...plan, risk: undefined }] }).success).toBe(false);
    expect(DtAgentPlans.safeParse({ overview: 'x', model: 'm', plans: [{ ...plan, risk: 'extreme' }] }).success).toBe(false);
    expect(DtAgentPlans.safeParse({ overview: 'x', model: 'm', requestId: 'nope', plans: [plan] }).success).toBe(false);
  });

  it('agent token scopes are de-duplicated and must be known', () => {
    expect(AgentTokenInput.parse({ name: 'studio', scopes: ['daytrading:read', 'daytrading:read'] }).scopes).toEqual(['daytrading:read']);
    expect(AgentTokenInput.safeParse({ name: 'studio', scopes: ['admin'] }).success).toBe(false);
    expect(AgentTokenInput.safeParse({ name: 'studio', scopes: [] }).success).toBe(false);
  });

  it('pages default to 20 rows, cap at 100, and take a UUID cursor; orders filter on open / closed / all', () => {
    expect(DtPageQuery.parse({})).toEqual({ limit: 20 });
    expect(DtPageQuery.parse({ limit: '50' }).limit).toBe(50);
    expect(DtPageQuery.safeParse({ limit: 500 }).success).toBe(false);
    expect(DtPageQuery.safeParse({ cursor: 'x; DROP TABLE' }).success).toBe(false);
    expect(DtOrderQuery.parse({}).status).toBe('all');
    expect(DtOrderQuery.parse({ status: 'open' }).status).toBe('open');
    expect(DtOrderQuery.safeParse({ status: 'pending' }).success).toBe(false);
  });
});
