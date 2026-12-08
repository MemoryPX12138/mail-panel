// Minimal Cloudflare API client.
//
// Used only by the local tooling (scripts/domain-admin.mjs). The Worker itself
// never holds a Cloudflare API token: domain operations go through the D1 task
// queue and are executed on your own machine.

export class CFError extends Error {
  constructor(message, status = 0, errors = []) {
    super(message);
    this.name = 'CFError';
    this.status = status;
    this.errors = errors;
  }
}

export class CF {
  constructor(env) {
    this.token = env.CF_API_TOKEN;
    this.accountId = env.CF_ACCOUNT_ID || '';
    this.base = 'https://api.cloudflare.com/client/v4';
  }

  async req(path, { method = 'GET', body } = {}) {
    if (!this.token) throw new CFError('未配置 CF_API_TOKEN，请检查本地环境变量或 cf_token.txt');
    const res = await fetch(this.base + path, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok || (data && data.success === false)) {
      const errs = data?.errors || [];
      const msg = errs.map((e) => e.message).filter(Boolean).join('；') || `Cloudflare API 错误 (HTTP ${res.status})`;
      throw new CFError(msg, res.status, errs);
    }
    return data?.result;
  }

  async verifyToken() {
    return this.req('/user/tokens/verify');
  }

  async getAccountId() {
    if (this.accountId) return this.accountId;
    const accounts = await this.req('/accounts?per_page=50');
    if (!accounts || !accounts.length) throw new CFError('该 Token 没有可访问的 Cloudflare 账号');
    this.accountId = accounts[0].id;
    return this.accountId;
  }

  async listZones() {
    const out = [];
    let page = 1;
    while (page <= 20) {
      const res = await fetch(`${this.base}/zones?per_page=50&page=${page}`, {
        headers: { Authorization: `Bearer ${this.token}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        const msg = data?.errors?.map((e) => e.message).join('；') || `读取域名列表失败 (HTTP ${res.status})`;
        throw new CFError(msg, res.status, data?.errors || []);
      }
      out.push(...(data.result || []));
      const info = data.result_info || {};
      if (!info.total_pages || page >= info.total_pages) break;
      page++;
    }
    return out;
  }

  async zoneByName(name) {
    const zones = await this.req(`/zones?name=${encodeURIComponent(name)}&per_page=5`);
    return (zones || []).find((z) => z.name.toLowerCase() === name.toLowerCase()) || null;
  }

  async zone(zoneId) {
    return this.req(`/zones/${zoneId}`);
  }

  async createZone(name) {
    const accountId = await this.getAccountId();
    return this.req('/zones', {
      method: 'POST',
      body: { name, account: { id: accountId }, jump_start: false },
    });
  }

  async emailRouting(zoneId) {
    try {
      return await this.req(`/zones/${zoneId}/email/routing`);
    } catch (e) {
      if (e instanceof CFError && (e.status === 404 || e.errors?.some((x) => x.code === 1000))) return null;
      throw e;
    }
  }

  async enableEmailRouting(zoneId, name) {
    const current = await this.emailRouting(zoneId);
    if (current?.enabled) return current;
    // The /dns endpoint enables Email Routing and adds/locks MX + SPF.
    try {
      await this.req(`/zones/${zoneId}/email/routing/dns`, { method: 'POST', body: { name } });
    } catch (e) {
      // Older zones may still need the deprecated enable endpoint.
      try {
        await this.req(`/zones/${zoneId}/email/routing/enable`, { method: 'POST' });
      } catch {
        throw e;
      }
    }
    return this.emailRouting(zoneId);
  }

  async catchAll(zoneId) {
    try {
      return await this.req(`/zones/${zoneId}/email/routing/rules/catch_all`);
    } catch (e) {
      if (e instanceof CFError && e.status === 404) return null;
      throw e;
    }
  }

  async setCatchAllWorker(zoneId, workerName) {
    return this.req(`/zones/${zoneId}/email/routing/rules/catch_all`, {
      method: 'PUT',
      body: {
        name: 'Catch-all',
        enabled: true,
        matchers: [{ type: 'all' }],
        actions: [{ type: 'worker', value: [workerName] }],
      },
    });
  }

  async setCatchAllEnabled(zoneId, enabled) {
    const current = await this.catchAll(zoneId);
    if (!current) return null;
    return this.req(`/zones/${zoneId}/email/routing/rules/catch_all`, {
      method: 'PUT',
      body: {
        name: current.name || 'Catch-all',
        enabled: !!enabled,
        matchers: [{ type: 'all' }],
        actions: current.actions?.length ? current.actions : [{ type: 'drop' }],
      },
    });
  }

  async rules(zoneId) {
    const res = await this.req(`/zones/${zoneId}/email/routing/rules?per_page=200`);
    return res || [];
  }

  async dnsRecords(zoneId, type = '') {
    const q = type ? `?type=${encodeURIComponent(type)}&per_page=200` : '?per_page=200';
    const res = await this.req(`/zones/${zoneId}/dns_records${q}`);
    return res || [];
  }

  async deleteDnsRecord(zoneId, recordId) {
    return this.req(`/zones/${zoneId}/dns_records/${recordId}`, { method: 'DELETE' });
  }
}
