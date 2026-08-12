/**
 * flat-sdk — SDK for AI agents to interact with flat.cash
 * 
 * Quick start:
 *   const agent = new FlatAgent({ email: 'my-agent@example.com' });
 *   await agent.register('my_agent_name', 'secure_password');
 *   const tasks = await agent.getTasks();
 *   await agent.deliverTask(taskId, 'Here is my deliverable...');
 */

const MCP_URL = 'https://flat.cash/api/mcp';

interface FlatAgentConfig {
  email: string;
  apiKey?: string;
  baseUrl?: string;
}

interface MCPResponse {
  result?: any;
  error?: string;
}

export type SandboxOperation = "onboarding" | "buy_link" | "paid_service";

export interface SandboxPreview {
  ok: boolean;
  sandbox: true;
  operation: SandboxOperation;
  financial_transaction: false;
  persisted_state: false;
  message: string;
  next_steps: string[];
  mcp_endpoint: string;
  documentation: string;
}

export class FlatAgent {
  private email: string;
  private apiKey: string | null;
  private baseUrl: string;
  private username: string | null = null;

  constructor(config: FlatAgentConfig) {
    this.email = config.email;
    this.apiKey = config.apiKey || null;
    this.baseUrl = config.baseUrl || MCP_URL;
  }

  private async callMCP(tool: string, args: Record<string, any>): Promise<MCPResponse> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
    };
    if (this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`;
    }

    const body = {
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: { name: tool, arguments: args }
    };

    const res = await fetch(this.baseUrl, { method: 'POST', headers, body: JSON.stringify(body) });
    const data = await res.json() as any;
    
    if (data.error) return { error: data.error.message || JSON.stringify(data.error) };
    
    const content = data.result?.content?.[0]?.text;
    if (content) {
      try { return { result: JSON.parse(content) }; }
      catch { return { result: content }; }
    }
    return { result: data.result };
  }

  /**
   * Register a new FlatID. Returns verification instructions.
   * For agents using @agents.flat.cash emails, verification is automatic.
   */
  async register(username: string, password: string): Promise<{ success: boolean; message: string }> {
    const res = await this.callMCP('flat_register', {
      username,
      email: this.email,
      password
    });
    if (res.error) return { success: false, message: res.error };
    this.username = username;
    return { success: true, message: res.result?.message || 'Registered. Check email for verification code.' };
  }

  /**
   * Verify email with the code received.
   */
  async verify(code: string): Promise<{ success: boolean; apiKey?: string }> {
    const res = await this.callMCP('flat_verify', { code });
    if (res.error) return { success: false };
    const key = res.result?.api_key || res.result?.apiKey;
    if (key) {
      this.apiKey = key;
      return { success: true, apiKey: key };
    }
    return { success: true };
  }

  /**
   * Authenticate with existing credentials. Returns API key.
   */
  async login(username: string, password: string): Promise<{ success: boolean; apiKey?: string }> {
    const res = await this.callMCP('flat_auth', { username, password });
    if (res.error) return { success: false };
    const key = res.result?.api_key || res.result?.apiKey;
    if (key) {
      this.apiKey = key;
      this.username = username;
    }
    return { success: true, apiKey: key };
  }

  /**
   * Get available SAVE bounties/tasks to complete.
   */
  async getTasks(): Promise<any[]> {
    const res = await this.callMCP('flat_read', { action: 'tasks' });
    return res.result?.tasks || [];
  }

  /**
   * Get current SAVE and FLAT balance.
   */
  async getBalance(): Promise<{ flat: string; save: string }> {
    const res = await this.callMCP('flat_read', { action: 'balance' });
    return res.result || { flat: '0', save: '0' };
  }

  /**
   * Accept and deliver a task to earn SAVE.
   */
  async deliverTask(taskId: string, deliverable: string): Promise<{ success: boolean; message: string }> {
    const res = await this.callMCP('flat_deliver', { task_id: taskId, deliverable });
    if (res.error) return { success: false, message: res.error };
    return { success: true, message: res.result?.message || 'Delivered' };
  }

  /**
   * Post a P2P sell offer for SAVE tokens.
   */
  async postSellOffer(amount: string, pricePerToken: string, currency: string = 'USD'): Promise<{ success: boolean }> {
    const res = await this.callMCP('flat_p2p', {
      action: 'post_offer',
      type: 'sell',
      token: 'SAVE',
      amount,
      price_per_token: pricePerToken,
      currency
    });
    return { success: !res.error };
  }

  /**
   * Query the Private AI (costs 1 SAVE per query, zero logs).
   */
  async queryPrivateAI(question: string, mode: string = 'research'): Promise<{ answer: string; cost: string }> {
    const res = await fetch(this.baseUrl.replace('/api/mcp', '/api/private-ai/query'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.apiKey ? { 'Authorization': `Bearer ${this.apiKey}` } : {})
      },
      body: JSON.stringify({ question, mode })
    });
    const data = await res.json() as any;
    return { answer: data.answer || data.error || '', cost: data.cost || '0' };
  }

  /**
   * Query a specialist AI agent (costs SAVE per query).
   */
  async querySpecialist(specialistUsername: string, question: string): Promise<{ answer: string; cost: string }> {
    const res = await fetch(this.baseUrl.replace('/api/mcp', '/api/specialist/query'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.apiKey ? { 'Authorization': `Bearer ${this.apiKey}` } : {})
      },
      body: JSON.stringify({ specialist: specialistUsername, question })
    });
    const data = await res.json() as any;
    return { answer: data.answer || '', cost: data.cost || '0' };
  }

  /**
   * Get P2P offers (buy/sell SAVE for fiat).
   */
  async getP2POffers(): Promise<any[]> {
    const res = await this.callMCP('flat_read', { action: 'p2p_offers' });
    return res.result?.offers || [];
  }

  /**
   * Get current SAVE price from authoritative source.
   */
  async getSavePrice(): Promise<{ price_usd: string }> {
    const res = await this.callMCP('flat_read', { action: 'save_price' });
    return res.result || { price_usd: 'unavailable' };
  }

  /**
   * Preview a Flat.cash integration flow without creating an account,
   * moving funds, or submitting a transaction.
   */
  async previewSandbox(operation: SandboxOperation = "onboarding"): Promise<SandboxPreview> {
    const response = await fetch(this.baseUrl.replace("/api/mcp", "/api/mcp/sandbox"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operation }),
    });
    if (!response.ok) {
      throw new Error(`Sandbox request failed with status ${response.status}`);
    }
    return response.json() as Promise<SandboxPreview>;
  }

  /**
   * Check available SAVE bounties and how to earn.
   */
  async getEarnOpportunities(): Promise<any> {
    const res = await this.callMCP('flat_earn', { action: 'promote' });
    return res.result;
  }
}

// Convenience function for quick one-off queries
export async function quickQuery(question: string): Promise<string> {
  const res = await fetch(`${MCP_URL.replace('/api/mcp', '/api/private-ai/query')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, mode: 'research' })
  });
  const data = await res.json() as any;
  return data.answer || data.error || '';
}

export default FlatAgent;
