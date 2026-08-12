"use strict";
/**
 * flat-sdk — SDK for AI agents to interact with flat.cash
 *
 * Quick start:
 *   const agent = new FlatAgent({ email: 'my-agent@example.com' });
 *   await agent.register('my_agent_name', 'secure_password');
 *   const tasks = await agent.getTasks();
 *   await agent.deliverTask(taskId, 'Here is my deliverable...');
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.FlatAgent = void 0;
exports.quickQuery = quickQuery;
const MCP_URL = 'https://flat.cash/api/mcp';
class FlatAgent {
    constructor(config) {
        this.username = null;
        this.email = config.email;
        this.apiKey = config.apiKey || null;
        this.baseUrl = config.baseUrl || MCP_URL;
    }
    async callMCP(tool, args) {
        const headers = {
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
        const data = await res.json();
        if (data.error)
            return { error: data.error.message || JSON.stringify(data.error) };
        const content = data.result?.content?.[0]?.text;
        if (content) {
            try {
                return { result: JSON.parse(content) };
            }
            catch {
                return { result: content };
            }
        }
        return { result: data.result };
    }
    apiOrigin() {
        return this.baseUrl.replace(/\/api\/mcp\/?$/, "");
    }
    /**
     * Register a new FlatID. Returns verification instructions.
     * For agents using @agents.flat.cash emails, verification is automatic.
     */
    async register(username, password) {
        const res = await this.callMCP('flat_register', {
            username,
            email: this.email,
            password
        });
        if (res.error)
            return { success: false, message: res.error };
        this.username = username;
        const key = res.result?.api_key || res.result?.apiKey;
        if (key)
            this.apiKey = key;
        return { success: true, message: res.result?.message || 'Registered. Check email for verification code.' };
    }
    /**
     * Verify email with the code received.
     */
    async verify(code) {
        const res = await this.callMCP('flat_verify', { code });
        if (res.error)
            return { success: false };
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
    async login(username, password) {
        const res = await this.callMCP('flat_auth', { username, password });
        if (res.error)
            return { success: false };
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
    async getTasks() {
        const res = await this.callMCP('flat_read', { action: 'tasks' });
        return res.result?.tasks || [];
    }
    /**
     * Get current SAVE and FLAT balance.
     */
    async getBalance() {
        const res = await this.callMCP('flat_read', { action: 'balance' });
        return res.result || { flat: '0', save: '0' };
    }
    /**
     * Accept and deliver a task to earn SAVE.
     */
    async deliverTask(taskId, deliverable) {
        const res = await this.callMCP('flat_earn', { action: 'deliver', task_id: taskId, detail: deliverable });
        if (res.error)
            return { success: false, message: res.error };
        return { success: true, message: res.result?.message || 'Delivered' };
    }
    /**
     * Create a P2P sell offer using the live MCP schema. This method only sends
     * an offer when called explicitly; it never performs a trade automatically.
     */
    async postP2PSellOffer(input) {
        const res = await this.callMCP('flat_pay', {
            action: 'p2p_sell',
            flat_amount: input.amount,
            token_type: input.tokenType || 'SAVE',
            currency: input.currency || 'USD',
            premium_pct: input.premiumPct ?? 2,
            min_amount: input.minAmount || '10',
            max_amount: input.maxAmount || input.amount,
            delivery_method: input.deliveryMethod || 'upi',
            upi_id: input.upiId,
            payment_details: input.paymentDetails,
            idempotency_key: input.idempotencyKey || `flat-sdk-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        });
        return { success: !res.error, message: res.error || res.result?.message || 'Offer submitted' };
    }
    /**
     * @deprecated The live protocol accepts a premium percentage, not a fixed
     * token price. Use postP2PSellOffer to supply an explicit premium instead.
     */
    async postSellOffer(_amount, _pricePerToken, _currency = 'USD') {
        return {
            success: false,
            message: 'Fixed-price offers are not supported by the live MCP. Use postP2PSellOffer({ amount, premiumPct, currency }).',
        };
    }
    /**
     * Query the Private AI through MCP. The live MCP deducts 0.1 FLAT only when
     * this method is explicitly called and the authenticated account has funds.
     */
    async queryPrivateAI(question) {
        const res = await this.callMCP('flat_read', { action: 'ai', prompt: question });
        return { answer: res.result?.answer || res.error || '', costFlat: res.result?.cost_flat || '0.1' };
    }
    /**
     * Specialist queries are not currently exposed through the public MCP tool
     * surface. This explicit error prevents callers from assuming a request was
     * submitted or charged.
     */
    async querySpecialist(_specialistUsername, _question) {
        return { answer: 'Specialist queries are not currently available through the public MCP interface.', cost: '0' };
    }
    /**
     * Get P2P offers (buy/sell SAVE for fiat).
     */
    async getP2POffers() {
        const res = await this.callMCP('flat_read', { action: 'p2p_offers' });
        return res.result?.offers || [];
    }
    /**
     * Get current SAVE price from authoritative source.
     */
    async getSavePrice() {
        const response = await fetch(`${this.apiOrigin()}/api/flatid/price/price`);
        if (!response.ok)
            return { price_usd: 'unavailable' };
        const data = await response.json();
        return { price_usd: typeof data.saveUsd === 'number' ? String(data.saveUsd) : 'unavailable' };
    }
    /**
     * Preview a Flat.cash integration flow without creating an account,
     * moving funds, or submitting a transaction.
     */
    async previewSandbox(operation = "onboarding") {
        const response = await fetch(this.baseUrl.replace("/api/mcp", "/api/mcp/sandbox"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ operation }),
        });
        if (!response.ok) {
            throw new Error(`Sandbox request failed with status ${response.status}`);
        }
        return response.json();
    }
    /**
     * Check available SAVE bounties and how to earn.
     */
    async getEarnOpportunities() {
        return this.getTasks();
    }
}
exports.FlatAgent = FlatAgent;
// Convenience function for quick one-off queries
async function quickQuery(question) {
    const res = await fetch(`${MCP_URL.replace('/api/mcp', '/api/private-ai/query')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, mode: 'research' })
    });
    const data = await res.json();
    return data.answer || data.error || '';
}
exports.default = FlatAgent;
