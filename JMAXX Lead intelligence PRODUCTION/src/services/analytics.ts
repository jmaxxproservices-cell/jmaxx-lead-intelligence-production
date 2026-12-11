import { AnalyticsMetrics, Lead, LeadClassification, ScoringFeedback } from '../types';

const API = '/api';

interface AnalyticsData {
  leads: Lead[];
  feedback: ScoringFeedback[];
}

async function getAnalyticsData(): Promise<AnalyticsData> {
  const response = await fetch(`${API}/analytics/data`);
  const result = await response.json();

  if (!response.ok || result.success === false) {
    throw new Error(result.error || `Error HTTP ${response.status}`);
  }

  return {
    leads: result.leads || [],
    feedback: result.feedback || [],
  };
}

export async function getAnalyticsMetrics(): Promise<AnalyticsMetrics> {
  const { leads, feedback } = await getAnalyticsData();
  return calculateMetrics(leads, feedback);
}

function calculateMetrics(
  leads: Lead[],
  feedback: ScoringFeedback[]
): AnalyticsMetrics {
  const wonLeads = leads.filter(lead => lead.status === 'won');
  const lostLeads = leads.filter(lead => lead.status === 'lost');
  const closedLeads = [...wonLeads, ...lostLeads];

  const totalRevenue = wonLeads.reduce((sum, lead) => sum + (Number(lead.revenue) || 0), 0);
  const wonDeals = wonLeads.length;
  const lostDeals = lostLeads.length;

  const conversionRate = closedLeads.length > 0
    ? (wonDeals / closedLeads.length) * 100
    : 0;

  const avgTimeToClose = closedLeads.length > 0
    ? closedLeads.reduce((sum, lead) => sum + (Number(lead.time_to_close_days) || 0), 0) / closedLeads.length
    : 0;

  const avgDealSize = wonDeals > 0 ? totalRevenue / wonDeals : 0;

  const revenueBySource: Record<string, number> = {};
  wonLeads.forEach(lead => {
    const source = lead.source || 'other';
    revenueBySource[source] = (revenueBySource[source] || 0) + (Number(lead.revenue) || 0);
  });

  return {
    totalRevenue,
    wonDeals,
    lostDeals,
    conversionRate,
    avgTimeToClose: Math.round(avgTimeToClose * 10) / 10,
    avgDealSize,
    revenueBySource,
    conversionByClassification: calculateClassificationStats(leads),
    classificationAccuracy: calculateAccuracyMetrics(feedback),
  };
}

function calculateClassificationStats(
  leads: Lead[]
): Record<LeadClassification, { won: number; total: number; rate: number }> {
  const classifications: LeadClassification[] = ['hot', 'high', 'medium', 'low'];
  const stats: Record<LeadClassification, { won: number; total: number; rate: number }> = {
    hot: { won: 0, total: 0, rate: 0 },
    high: { won: 0, total: 0, rate: 0 },
    medium: { won: 0, total: 0, rate: 0 },
    low: { won: 0, total: 0, rate: 0 },
  };

  leads.forEach(lead => {
    const classification = lead.classification as LeadClassification;
    if (classification && stats[classification] && (lead.status === 'won' || lead.status === 'lost')) {
      stats[classification].total++;
      if (lead.status === 'won') stats[classification].won++;
    }
  });

  classifications.forEach(classification => {
    const item = stats[classification];
    item.rate = item.total > 0 ? Math.round((item.won / item.total) * 100) : 0;
  });

  return stats;
}

function calculateAccuracyMetrics(feedback: ScoringFeedback[]) {
  return {
    accurate: feedback.filter(item => item.is_accurate === true).length,
    falsePositives: feedback.filter(item => item.false_positive === true).length,
    falseNegatives: feedback.filter(item => item.false_negative === true).length,
  };
}

export async function getRevenueByMonth(): Promise<Array<{ month: string; revenue: number; count: number }>> {
  const { leads } = await getAnalyticsData();
  const monthlyData: Record<string, { revenue: number; count: number }> = {};

  leads.filter(lead => lead.status === 'won' && lead.closed_at).forEach(lead => {
    const month = new Date(lead.closed_at as string).toISOString().slice(0, 7);
    if (!monthlyData[month]) monthlyData[month] = { revenue: 0, count: 0 };
    monthlyData[month].revenue += Number(lead.revenue) || 0;
    monthlyData[month].count++;
  });

  return Object.entries(monthlyData)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, data]) => ({ month, ...data }));
}

export async function getPerformanceTrends(): Promise<{
  thisMonth: { won: number; revenue: number };
  lastMonth: { won: number; revenue: number };
  trend: number;
}> {
  const { leads } = await getAnalyticsData();
  const now = new Date();
  const thisMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const previousDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonthKey = `${previousDate.getFullYear()}-${String(previousDate.getMonth() + 1).padStart(2, '0')}`;

  const thisMonthLeads = leads.filter(lead =>
    lead.status === 'won' && lead.closed_at?.slice(0, 7) === thisMonthKey
  );
  const lastMonthLeads = leads.filter(lead =>
    lead.status === 'won' && lead.closed_at?.slice(0, 7) === lastMonthKey
  );

  const thisMonthRevenue = thisMonthLeads.reduce((sum, lead) => sum + (Number(lead.revenue) || 0), 0);
  const lastMonthRevenue = lastMonthLeads.reduce((sum, lead) => sum + (Number(lead.revenue) || 0), 0);

  const trend = lastMonthRevenue > 0
    ? ((thisMonthRevenue - lastMonthRevenue) / lastMonthRevenue) * 100
    : 0;

  return {
    thisMonth: { won: thisMonthLeads.length, revenue: thisMonthRevenue },
    lastMonth: { won: lastMonthLeads.length, revenue: lastMonthRevenue },
    trend: Math.round(trend * 10) / 10,
  };
}
