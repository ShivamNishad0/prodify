'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { FiDownload, FiPlus, FiPlay, FiClock, FiTrash2, FiFilter } from 'react-icons/fi';
import apiClient, { downloadAuthenticatedFile } from '@/core/api/client';

const ENTITIES = ['leads', 'deals', 'customers', 'orders', 'invoices', 'payments', 'tickets', 'inventory', 'campaigns'];

export default function Reports() {
  const [savedReports, setSavedReports] = useState<any[]>([]);
  const [reportResult, setReportResult] = useState<{ total: number; grouped: any[]; rows: any[] } | null>(null);
  const [loading, setLoading] = useState(false);

  const [builder, setBuilder] = useState({
    name: '',
    entity: 'orders',
    startDate: '',
    endDate: '',
    status: '',
    groupBy: 'status',
    scheduleEnabled: false,
    scheduleFrequency: 'weekly',
  });

  const fetchSaved = useCallback(async () => {
    try {
      const res = await apiClient.get('/analytics/saved-reports');
      setSavedReports(Array.isArray(res.data) ? res.data : []);
    } catch {
      setSavedReports([]);
    }
  }, []);

  useEffect(() => {
    fetchSaved();
  }, [fetchSaved]);

  const handleRunCustom = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLoading(true);
    try {
      const res = await apiClient.post('/analytics/custom-report', {
        entity: builder.entity,
        startDate: builder.startDate || undefined,
        endDate: builder.endDate || undefined,
        status: builder.status || undefined,
        groupBy: builder.groupBy || undefined,
      });
      setReportResult(res.data);
    } catch (err) {
      console.error('Failed to run custom report', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveReport = async () => {
    if (!builder.name.trim()) return;
    try {
      await apiClient.post('/analytics/saved-reports', {
        name: builder.name,
        entity: builder.entity,
        filters: {
          startDate: builder.startDate || null,
          endDate: builder.endDate || null,
          status: builder.status,
          groupBy: builder.groupBy,
        },
        schedule: {
          enabled: builder.scheduleEnabled,
          frequency: builder.scheduleFrequency,
        },
      });
      setBuilder({ ...builder, name: '' });
      fetchSaved();
    } catch (err) {
      console.error('Failed to save report', err);
    }
  };

  const handleExport = async (type: string, format: 'csv' | 'excel' | 'pdf') => {
    try {
      const ext = format === 'excel' ? 'xls' : format;
      const params = new URLSearchParams({ type, format });
      if (builder.startDate) params.set('startDate', builder.startDate);
      if (builder.endDate) params.set('endDate', builder.endDate);
      await downloadAuthenticatedFile(`/analytics/export?${params.toString()}`, `${type}_report.${ext}`);
    } catch (err) {
      console.error('Failed to export report', err);
    }
  };

  return (
    <div className="p-6 max-w-[1440px] mx-auto space-y-6 min-h-[90vh]">
      <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6 rounded-2xl shadow-lg flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="m-0 mb-1 text-2xl font-bold">Custom Report Builder & Exports</h1>
          <p className="m-0 text-sm opacity-90">Drill-down queries, saved & scheduled reports, and CSV/Excel/PDF exports</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => handleExport(builder.entity, 'csv')} className="bg-white/20 hover:bg-white/30 text-white px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5">
            <FiDownload /> Export CSV
          </button>
          <button onClick={() => handleExport(builder.entity, 'excel')} className="bg-white/20 hover:bg-white/30 text-white px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5">
            <FiDownload /> Export Excel
          </button>
          <button onClick={() => handleExport(builder.entity, 'pdf')} className="bg-white text-brand-primary px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5">
            <FiDownload /> Export PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Report Builder Form */}
        <form onSubmit={handleRunCustom} className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3 h-fit">
          <h3 className="text-base font-bold text-gray-800 m-0 flex items-center gap-1.5"><FiFilter /> Custom Report Builder</h3>
          <select value={builder.entity} onChange={(e) => setBuilder({ ...builder, entity: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm capitalize">
            {ENTITIES.map((ent) => <option key={ent} value={ent}>{ent}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input type="date" value={builder.startDate} onChange={(e) => setBuilder({ ...builder, startDate: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs" />
            <input type="date" value={builder.endDate} onChange={(e) => setBuilder({ ...builder, endDate: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="Status Filter (optional)" value={builder.status} onChange={(e) => setBuilder({ ...builder, status: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs" />
            <input placeholder="Group By (e.g. status)" value={builder.groupBy} onChange={(e) => setBuilder({ ...builder, groupBy: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs" />
          </div>
          <button type="submit" className="w-full py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold flex items-center justify-center gap-1.5">
            <FiPlay /> {loading ? 'Running...' : 'Run Report'}
          </button>

          <div className="pt-3 border-t border-gray-100 space-y-2">
            <input placeholder="Save Report As..." value={builder.name} onChange={(e) => setBuilder({ ...builder, name: e.target.value })} className="w-full p-2 border border-gray-200 rounded-lg text-xs" />
            <div className="flex items-center justify-between text-xs text-gray-600">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={builder.scheduleEnabled} onChange={(e) => setBuilder({ ...builder, scheduleEnabled: e.target.checked })} />
                Schedule Report
              </label>
              <select value={builder.scheduleFrequency} onChange={(e) => setBuilder({ ...builder, scheduleFrequency: e.target.value })} className="p-1 border border-gray-200 rounded text-xs">
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
            <button type="button" onClick={handleSaveReport} className="w-full py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-xl text-xs font-bold flex items-center justify-center gap-1">
              <FiPlus /> Save Report
            </button>
          </div>
        </form>

        {/* Results & Saved Reports */}
        <div className="lg:col-span-2 space-y-5">
          {reportResult && (
            <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="text-base font-bold text-gray-800 m-0">Report Results ({reportResult.total} records)</h3>
              </div>

              {reportResult.grouped?.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {reportResult.grouped.map((g: any, i: number) => (
                    <span key={i} className="px-3 py-1 rounded-full bg-brand-primary/10 text-brand-primary text-xs font-bold">
                      {String(g._id || 'N/A')}: {g.count}
                    </span>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase">
                      <th className="p-2.5">ID</th>
                      <th className="p-2.5">Name / Subject / Number</th>
                      <th className="p-2.5">Status</th>
                      <th className="p-2.5">Amount / Value</th>
                      <th className="p-2.5">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportResult.rows.map((r: any) => (
                      <tr key={r._id} className="border-b border-gray-100">
                        <td className="p-2.5 font-mono text-gray-500">{String(r._id).slice(-6)}</td>
                        <td className="p-2.5 font-bold text-gray-800">{r.name || r.title || r.subject || r.invoiceNumber || r.orderNumber || r.ticketNumber || 'Record'}</td>
                        <td className="p-2.5 capitalize">{r.status || r.stage || '—'}</td>
                        <td className="p-2.5">{r.totalAmount ?? r.value ?? r.amount ?? r.quantity ?? '—'}</td>
                        <td className="p-2.5 text-gray-500">{r.createdAt ? new Date(r.createdAt).toLocaleDateString() : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold text-gray-800 m-0">Saved & Scheduled Reports</h3>
              <button
                onClick={async () => { await apiClient.post('/analytics/saved-reports/run-scheduled'); fetchSaved(); }}
                className="px-3 py-1.5 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-lg flex items-center gap-1"
              >
                <FiClock /> Run Scheduled
              </button>
            </div>
            {savedReports.length === 0 ? (
              <p className="text-sm text-gray-400">No saved reports yet.</p>
            ) : (
              savedReports.map((sr) => (
                <div key={sr._id} className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex justify-between items-center text-xs">
                  <div>
                    <strong className="text-gray-800">{sr.name}</strong> ({sr.entity})
                    {sr.schedule?.enabled && (
                      <span className="ml-2 px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">
                        Scheduled: {sr.schedule.frequency}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={async () => { await apiClient.delete(`/analytics/saved-reports/${sr._id}`); fetchSaved(); }}
                    className="text-gray-400 hover:text-red-500 p-1"
                  >
                    <FiTrash2 />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
