import { Lead, LeadStatus, ScoringFeedback, RevenueHistory } from '../types';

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

export interface RevenueUpdate {
  leadId: string;
  revenue: number | null;
  currency?: string;
}

export interface CloseLeadResult {
  success: boolean;
  lead: Lead | null;
  feedback: ScoringFeedback | null;
  error?: string;
}

export async function updateLeadRevenue(
  leadId: string,
  revenue: number | null,
  currency: string = 'CHF'
): Promise<{ success: boolean; error?: string }> {
  try {
    await api(`/leads/${encodeURIComponent(leadId)}/revenue`, {
      method: 'POST',
      body: JSON.stringify({ revenue, currency }),
    });
    return { success: true };
  } catch (error) {
    return { success: false, error: (error as Error).message };
  }
}

export async function closeLeadAsWon(
  leadId: string,
  revenue: number
): Promise<CloseLeadResult> {
  try {
    const result = await api<{ lead: Lead }>(
      `/leads/${encodeURIComponent(leadId)}/close`,
      {
        method: 'POST',
        body: JSON.stringify({ outcome: 'won', revenue }),
      }
    );
    return { success: true, lead: result.lead, feedback: null };
  } catch (error) {
    return { success: false, lead: null, feedback: null, error: (error as Error).message };
  }
}

export async function closeLeadAsLost(
  leadId: string,
  reason?: string
): Promise<CloseLeadResult> {
  try {
    const result = await api<{ lead: Lead }>(
      `/leads/${encodeURIComponent(leadId)}/close`,
      {
        method: 'POST',
        body: JSON.stringify({ outcome: 'lost', reason }),
      }
    );
    return { success: true, lead: result.lead, feedback: null };
  } catch (error) {
    return { success: false, lead: null, feedback: null, error: (error as Error).message };
  }
}

export async function getRevenueHistory(leadId: string): Promise<RevenueHistory[]> {
  const result = await api<{ history: RevenueHistory[] }>(
    `/leads/${encodeURIComponent(leadId)}/revenue-history`
  );
  return result.history || [];
}

export async function getScoringFeedback(): Promise<ScoringFeedback[]> {
  const result = await api<{ feedback: ScoringFeedback[] }>('/analytics/data');
  return result.feedback || [];
}

export async function reopenLead(
  leadId: string,
  newStatus: LeadStatus = 'contacted'
): Promise<{ success: boolean; error?: string }> {
  const validStatuses: LeadStatus[] = ['new', 'contacted', 'quoted'];
  if (!validStatuses.includes(newStatus)) {
    return { success: false, error: 'Estado no válido para reabrir.' };
  }

  try {
    await api(`/leads/${encodeURIComponent(leadId)}/reopen`, {
      method: 'POST',
      body: JSON.stringify({ status: newStatus }),
    });
    return { success: true };
  } catch (error) {
    return { success: false, error: (error as Error).message };
  }
}
