import { describe, expect, it } from 'vitest';
import { DtAgentPlans, DtSymbol } from './daytrading';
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
});
