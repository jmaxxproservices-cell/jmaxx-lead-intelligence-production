import { Lead, LeadStatus, Activity } from '../types';

const API = '/api';

async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const result = await response.json();
  if (!response.ok || result.success === false) {
    throw new Error(result.error || `Error HTTP ${response.status}`);
  }
  return result as T;
}

function queryString(filters?: {
  status?: LeadStatus;
  source?: string;
  priority?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  const params = new URLSearchParams();
  if (filters?.status) params.set('status', filters.status);
  if (filters?.source) params.set('source', filters.source);
  if (filters?.priority) params.set('priority', filters.priority);
  if (filters?.search) params.set('search', filters.search);
  if (filters?.limit) params.set('limit', String(filters.limit));
  if (filters?.offset) params.set('offset', String(filters.offset));
  return params.toString();
}

export async function getLeads(filters?: {
  status?: LeadStatus;
  source?: string;
  priority?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ data: Lead[] | null; error: string | null; count?: number }> {
  try {
    const result = await api<{ data: Lead[]; count: number }>(
      `/leads${queryString(filters) ? `?${queryString(filters)}` : ''}`
    );
    return { data: result.data, count: result.count, error: null };
  } catch (error) {
    return { data: null, error: (error as Error).message };
  }
}

export async function getLeadById(id: string): Promise<{ data: Lead | null; error: string | null }> {
  try {
    const result = await api<{ lead: Lead }>(`/leads/${encodeURIComponent(id)}`);
    return { data: result.lead, error: null };
  } catch (error) {
    return { data: null, error: (error as Error).message };
  }
}

export async function createLead(lead: Partial<Lead>): Promise<{ data: Lead | null; error: string | null }> {
  try {
    const result = await api<{ lead: Lead }>('/leads', {
      method: 'POST',
      body: JSON.stringify(lead),
    });
    return { data: result.lead, error: null };
  } catch (error) {
    return { data: null, error: (error as Error).message };
  }
}

export async function updateLead(id: string, updates: Partial<Lead>): Promise<{ data: Lead | null; error: string | null }> {
  try {
    const result = await api<{ lead: Lead }>(`/leads/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    });
    return { data: result.lead, error: null };
  } catch (error) {
    return { data: null, error: (error as Error).message };
  }
}

export async function deleteLead(id: string): Promise<{ error: string | null }> {
  try {
    await api(`/leads/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return { error: null };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

export async function getLeadStats(): Promise<{
  data: {
    new: number; contacted: number; quoted: number; won: number; lost: number;
    total: number; hot: number; high: number; medium: number; low: number;
  } | null;
  error: string | null;
}> {
  try {
    const result = await api<{ stats: Record<string, number> }>('/leads/stats');
    const s = result.stats;
    return {
      data: {
        new: s.new || 0, contacted: s.contacted || 0, quoted: s.quoted || 0,
        won: s.won || 0, lost: s.lost || 0, total: s.total || 0,
        hot: s.hot || 0, high: s.high || 0, medium: s.medium || 0, low: s.low || 0,
      },
      error: null,
    };
  } catch (error) {
    return { data: null, error: (error as Error).message };
  }
}

export async function markLeadAsHot(leadId: string): Promise<{ error: string | null }> {
  try {
    await api(`/leads/${encodeURIComponent(leadId)}/hot`, { method: 'POST' });
    return { error: null };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

export async function recalculateLeadScore(leadId: string): Promise<{ score: number; error: string | null }> {
  try {
    const result = await api<{ score: number }>(
      `/leads/${encodeURIComponent(leadId)}/recalculate`, { method: 'POST' }
    );
    return { score: result.score, error: null };
  } catch (error) {
    return { score: 0, error: (error as Error).message };
  }
}

export async function getActivities(leadId: string): Promise<{ data: Activity[] | null; error: string | null }> {
  try {
    const result = await api<{ activities: Activity[] }>(
      `/leads/${encodeURIComponent(leadId)}/activities`
    );
    return { data: result.activities, error: null };
  } catch (error) {
    return { data: null, error: (error as Error).message };
  }
}

export async function addNote(leadId: string, note: string): Promise<{ error: string | null }> {
  try {
    await api(`/leads/${encodeURIComponent(leadId)}/activities`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
    return { error: null };
  } catch (error) {
    return { error: (error as Error).message };
  }
}
