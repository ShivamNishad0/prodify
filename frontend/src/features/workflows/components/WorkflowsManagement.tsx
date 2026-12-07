'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  FiZap,
  FiPlus,
  FiPlay,
  FiRefreshCw,
  FiTrash2,
  FiClock,
  FiActivity,
  FiLayers,
  FiCheckCircle,
  FiAlertTriangle,
} from 'react-icons/fi';
import apiClient from '@/core/api/client';

const ACTION_TYPES = [
  { value: 'notify_user', label: 'Send Notification' },
  { value: 'create_task', label: 'Create Follow-up Task' },
  { value: 'assign_owner', label: 'Assign Sales/Support Owner' },
  { value: 'send_email', label: 'Send Email' },
  { value: 'create_order', label: 'Create Order' },
  { value: 'escalate_ticket', label: 'Escalate Ticket' },
  { value: 'enroll_campaign', label: 'Enroll in Retention Campaign' },
  { value: 'webhook', label: 'Call Webhook' },
];

export default function WorkflowsManagement() {
  const [activeTab, setActiveTab] = useState<'workflows' | 'jobs' | 'logs'>('workflows');
  const [workflows, setWorkflows] = useState<any[]>([]);
  const [triggers, setTriggers] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    name: '',
    description: '',
    trigger: 'lead.created',
    conditionLogic: 'AND',
    condField: '',
    condOperator: 'equals',
    condValue: '',
    actionType: 'create_task',
    actionTitle: 'Follow up on {{name}}',
    actionMessage: 'Workflow {{name}} triggered',
    webhookUrl: '',
  });

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [wfRes, trigRes, jobRes, logRes] = await Promise.all([
        apiClient.get('/workflows').catch(() => ({ data: [] })),
        apiClient.get('/workflows/triggers').catch(() => ({ data: [] })),
        apiClient.get('/workflows/jobs').catch(() => ({ data: [] })),
        apiClient.get('/workflows/logs').catch(() => ({ data: [] })),
      ]);
      setWorkflows(Array.isArray(wfRes.data) ? wfRes.data : []);
      setTriggers(Array.isArray(trigRes.data) ? trigRes.data : []);
      setJobs(Array.isArray(jobRes.data) ? jobRes.data : []);
      setLogs(Array.isArray(logRes.data) ? logRes.data : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const conditions = form.condField.trim()
        ? [{ field: form.condField.trim(), operator: form.condOperator, value: form.condValue }]
        : [];
      const config: any = {};
      if (form.actionType === 'create_task') config.title = form.actionTitle;
      if (form.actionType === 'notify_user') config.message = form.actionMessage;
      if (form.actionType === 'webhook') config.url = form.webhookUrl;

      await apiClient.post('/workflows', {
        name: form.name,
        description: form.description,
        trigger: form.trigger,
        conditionLogic: form.conditionLogic,
        conditions,
        actions: [{ type: form.actionType, config }],
      });
      setShowModal(false);
      setForm({
        name: '',
        description: '',
        trigger: 'lead.created',
        conditionLogic: 'AND',
        condField: '',
        condOperator: 'equals',
        condValue: '',
        actionType: 'create_task',
        actionTitle: 'Follow up on {{name}}',
        actionMessage: 'Workflow {{name}} triggered',
        webhookUrl: '',
      });
      fetchAll();
    } catch (err) {
      console.error('Failed to create workflow', err);
    }
  };

  const handleToggleActive = async (wf: any) => {
    try {
      await apiClient.put(`/workflows/${wf._id}`, { isActive: !wf.isActive });
      fetchAll();
    } catch (err) {
      console.error(err);
    }
  };

  const handleTest = async (id: string) => {
    try {
      await apiClient.post(`/workflows/${id}/test`, { payload: { name: 'Test Record', source: 'website', value: 5000 } });
      fetchAll();
    } catch (err) {
      console.error(err);
    }
  };

  const handleRunScheduled = async () => {
    try {
      await apiClient.post('/workflows/run-scheduled');
      fetchAll();
    } catch (err) {
      console.error(err);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    try {
      await apiClient.post(`/workflows/jobs/${jobId}/retry`);
      fetchAll();
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="p-6 max-w-[1440px] mx-auto min-h-[90vh]">
      <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6 rounded-2xl shadow-lg mb-5 flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="m-0 mb-1 text-2xl font-bold flex items-center gap-2"><FiZap /> Workflow Automation Engine</h1>
          <p className="m-0 text-sm opacity-90">Event-driven triggers, conditions, background job queue, retries & execution logs</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={handleRunScheduled} className="bg-white/15 hover:bg-white/25 text-white px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-1.5">
            <FiClock /> Run Scheduled Checks
          </button>
          <button onClick={() => setShowModal(true)} className="bg-white text-brand-primary px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-1.5 hover:bg-gray-100">
            <FiPlus /> New Workflow
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 bg-white p-1.5 rounded-xl border border-gray-200 shadow-sm w-fit mb-5">
        <button onClick={() => setActiveTab('workflows')} className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${activeTab === 'workflows' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}>
          <FiLayers /> Workflows ({workflows.length})
        </button>
        <button onClick={() => setActiveTab('jobs')} className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${activeTab === 'jobs' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}>
          <FiRefreshCw /> Event Queue & Jobs ({jobs.length})
        </button>
        <button onClick={() => setActiveTab('logs')} className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${activeTab === 'logs' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}>
          <FiActivity /> Execution Logs ({logs.length})
        </button>
      </div>

      {/* TAB 1: WORKFLOWS */}
      {activeTab === 'workflows' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500">
                <th className="p-4">Workflow</th>
                <th className="p-4">Trigger</th>
                <th className="p-4">Conditions & Actions</th>
                <th className="p-4">Runs / Failed</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="p-8 text-center text-gray-400">Loading workflows...</td></tr>
              ) : workflows.length === 0 ? (
                <tr><td colSpan={6} className="p-8 text-center text-gray-400">No workflows configured yet.</td></tr>
              ) : (
                workflows.map((wf) => (
                  <tr key={wf._id} className="border-b border-gray-100 hover:bg-gray-50/50">
                    <td className="p-4">
                      <div className="font-bold text-gray-800 text-sm">{wf.name} <span className="text-[10px] text-gray-400">v{wf.version || 1}</span></div>
                      {wf.description && <div className="text-xs text-gray-500">{wf.description}</div>}
                    </td>
                    <td className="p-4 text-xs font-mono text-brand-primary font-bold">{wf.trigger}</td>
                    <td className="p-4 text-xs text-gray-600">
                      {wf.conditions?.length || 0} condition(s) → {wf.actions?.map((a: any) => a.type).join(', ')}
                    </td>
                    <td className="p-4 text-xs font-semibold">
                      <span className="text-emerald-600">{wf.executionCount || 0}</span> / <span className="text-red-600">{wf.failedCount || 0}</span>
                    </td>
                    <td className="p-4">
                      <button
                        onClick={() => handleToggleActive(wf)}
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${wf.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-600'}`}
                      >
                        {wf.isActive ? 'Active' : 'Paused'}
                      </button>
                    </td>
                    <td className="p-4 text-right space-x-2">
                      <button onClick={() => handleTest(wf._id)} className="px-2.5 py-1 bg-blue-50 text-blue-700 text-xs font-bold rounded hover:bg-blue-100 inline-flex items-center gap-1">
                        <FiPlay size={11} /> Test
                      </button>
                      <button
                        onClick={async () => { await apiClient.delete(`/workflows/${wf._id}`); fetchAll(); }}
                        className="p-1 text-gray-400 hover:text-red-500"
                      >
                        <FiTrash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: EVENT QUEUE & JOBS */}
      {activeTab === 'jobs' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500">
                <th className="p-4">Workflow</th>
                <th className="p-4">Trigger</th>
                <th className="p-4">Status</th>
                <th className="p-4">Attempts</th>
                <th className="p-4">Error</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job._id} className="border-b border-gray-100">
                  <td className="p-4 text-sm font-bold text-gray-800">{job.workflow?.name || 'Workflow'}</td>
                  <td className="p-4 text-xs font-mono text-gray-600">{job.trigger}</td>
                  <td className="p-4">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold capitalize ${
                      job.status === 'completed' ? 'bg-emerald-100 text-emerald-700' :
                      job.status === 'failed' ? 'bg-red-100 text-red-700' :
                      'bg-amber-100 text-amber-700'
                    }`}>
                      {job.status}
                    </span>
                  </td>
                  <td className="p-4 text-xs">{job.attempts} / {job.maxAttempts}</td>
                  <td className="p-4 text-xs text-red-600">{job.lastError || '—'}</td>
                  <td className="p-4 text-right">
                    {(job.status === 'failed' || job.status === 'retrying') && (
                      <button onClick={() => handleRetryJob(job._id)} className="px-2.5 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded hover:bg-indigo-100 inline-flex items-center gap-1">
                        <FiRefreshCw size={11} /> Retry
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: EXECUTION LOGS */}
      {activeTab === 'logs' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500">
                <th className="p-4">Time</th>
                <th className="p-4">Workflow</th>
                <th className="p-4">Trigger</th>
                <th className="p-4">Status</th>
                <th className="p-4">Duration</th>
                <th className="p-4">Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log._id} className="border-b border-gray-100 text-xs">
                  <td className="p-4 text-gray-500">{new Date(log.createdAt).toLocaleString()}</td>
                  <td className="p-4 font-bold text-gray-800">{log.workflow?.name || 'Workflow'} (v{log.workflowVersion})</td>
                  <td className="p-4 font-mono text-gray-600">{log.trigger}</td>
                  <td className="p-4">
                    <span className={`inline-flex items-center gap-1 font-bold capitalize ${log.status === 'success' ? 'text-emerald-600' : log.status === 'failed' ? 'text-red-600' : 'text-gray-500'}`}>
                      {log.status === 'success' ? <FiCheckCircle /> : <FiAlertTriangle />} {log.status}
                    </span>
                  </td>
                  <td className="p-4">{log.durationMs}ms</td>
                  <td className="p-4 text-gray-600">
                    {log.error || log.actionsExecuted?.map((a: any) => `${a.type}:${a.status}`).join(', ') || 'Condition not matched'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* CREATE WORKFLOW MODAL */}
      {showModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white rounded-2xl p-6 w-full max-w-lg space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0">Create Automation Workflow</h3>
            <input required placeholder="Workflow Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <select value={form.trigger} onChange={(e) => setForm({ ...form, trigger: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
              {(triggers.length > 0 ? triggers : [{ key: 'lead.created', label: 'New Lead Created' }]).map((t: any) => (
                <option key={t.key} value={t.key}>{t.label} ({t.key})</option>
              ))}
            </select>

            <div className="grid grid-cols-3 gap-2">
              <input placeholder="Condition Field (e.g. source)" value={form.condField} onChange={(e) => setForm({ ...form, condField: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs" />
              <select value={form.condOperator} onChange={(e) => setForm({ ...form, condOperator: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs">
                <option value="equals">Equals</option>
                <option value="contains">Contains</option>
                <option value="gt">Greater Than</option>
                <option value="lt">Less Than</option>
              </select>
              <input placeholder="Value (e.g. website)" value={form.condValue} onChange={(e) => setForm({ ...form, condValue: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs" />
            </div>

            <select value={form.actionType} onChange={(e) => setForm({ ...form, actionType: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
              {ACTION_TYPES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>

            {form.actionType === 'create_task' && (
              <input placeholder="Task Title" value={form.actionTitle} onChange={(e) => setForm({ ...form, actionTitle: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            )}
            {form.actionType === 'notify_user' && (
              <input placeholder="Notification Message" value={form.actionMessage} onChange={(e) => setForm({ ...form, actionMessage: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            )}
            {form.actionType === 'webhook' && (
              <input type="url" placeholder="Webhook URL" value={form.webhookUrl} onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Save Workflow</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
