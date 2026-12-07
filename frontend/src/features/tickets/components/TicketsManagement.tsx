'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  FiMessageSquare,
  FiPlus,
  FiSearch,
  FiCheckCircle,
  FiClock,
  FiAlertCircle,
  FiSend,
  FiPaperclip,
  FiAlertTriangle,
  FiRefreshCw,
  FiStar,
  FiShield,
  FiBarChart2,
  FiLock,
  FiBookOpen,
  FiTrash2,
} from 'react-icons/fi';
import apiClient from '@/core/api/client';
import { useAuth } from '@/providers/AuthProvider';

const CATEGORIES = ['General', 'Billing', 'Technical', 'Account', 'Feature Request', 'Bug'];
const QUEUES = ['General', 'Billing', 'Technical', 'Onboarding', 'VIP'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const STATUSES = ['open', 'in_progress', 'waiting_on_customer', 'escalated', 'resolved', 'closed', 'reopened'];

export default function TicketsManagement() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'tickets' | 'sla' | 'performance'>('tickets');
  const [queueScope, setQueueScope] = useState<'all' | 'mine' | 'unassigned' | 'team'>('all');
  const [tickets, setTickets] = useState<any[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null);
  const [customers, setCustomers] = useState<any[]>([]);
  const [agents, setAgents] = useState<any[]>([]);
  const [suggestedArticles, setSuggestedArticles] = useState<any[]>([]);
  const [slaPolicies, setSlaPolicies] = useState<any[]>([]);
  const [performance, setPerformance] = useState<any | null>(null);

  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');

  const [replyMsg, setReplyMsg] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    customer: '',
    requesterName: '',
    requesterEmail: '',
    subject: '',
    description: '',
    category: 'General',
    queue: 'General',
    priority: 'medium',
    assignedTo: '',
  });

  const [slaForm, setSlaForm] = useState({
    name: '',
    priority: 'medium',
    firstResponseMinutes: 240,
    resolutionMinutes: 1440,
    escalationEnabled: true,
  });

  const [csatRating, setCsatRating] = useState(5);
  const [csatComment, setCsatComment] = useState('');

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (queueScope !== 'all') params.scope = queueScope;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (priorityFilter !== 'all') params.priority = priorityFilter;
      if (searchTerm.trim()) params.search = searchTerm.trim();

      const res = await apiClient.get('/tickets', { params });
      setTickets(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Failed to fetch tickets', err);
    } finally {
      setLoading(false);
    }
  }, [queueScope, statusFilter, priorityFilter, searchTerm]);

  const fetchTicketDetail = async (id: string) => {
    try {
      const res = await apiClient.get(`/tickets/${id}`);
      setSelectedTicket(res.data);
      if (res.data?.subject) {
        apiClient
          .get('/kb/suggest', { params: { q: res.data.subject } })
          .then((kbRes) => setSuggestedArticles(Array.isArray(kbRes.data) ? kbRes.data : []))
          .catch(() => setSuggestedArticles([]));
      }
    } catch (err) {
      console.error('Failed to fetch ticket detail', err);
    }
  };

  const fetchMeta = async () => {
    try {
      const [custRes, usersRes] = await Promise.all([
        apiClient.get('/customers').catch(() => ({ data: [] })),
        apiClient.get('/users').catch(() => ({ data: [] })),
      ]);
      setCustomers(Array.isArray(custRes.data) ? custRes.data : custRes.data?.customers || []);
      setAgents(Array.isArray(usersRes.data) ? usersRes.data : usersRes.data?.users || []);
    } catch {
      // Non-fatal
    }
  };

  const fetchSlaPolicies = async () => {
    try {
      const res = await apiClient.get('/tickets/sla-policies');
      setSlaPolicies(Array.isArray(res.data) ? res.data : []);
    } catch {
      setSlaPolicies([]);
    }
  };

  const fetchPerformance = async () => {
    try {
      const res = await apiClient.get('/tickets/reports/performance');
      setPerformance(res.data);
    } catch {
      setPerformance(null);
    }
  };

  useEffect(() => {
    fetchMeta();
  }, []);

  useEffect(() => {
    if (activeTab === 'tickets') fetchTickets();
    if (activeTab === 'sla') fetchSlaPolicies();
    if (activeTab === 'performance') fetchPerformance();
  }, [activeTab, fetchTickets]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: any = {
        subject: createForm.subject,
        description: createForm.description,
        category: createForm.category,
        queue: createForm.queue,
        priority: createForm.priority,
      };
      if (createForm.customer) payload.customer = createForm.customer;
      else {
        payload.requesterName = createForm.requesterName;
        payload.requesterEmail = createForm.requesterEmail;
      }
      if (createForm.assignedTo) payload.assignedTo = createForm.assignedTo;

      const res = await apiClient.post('/tickets', payload);
      setShowCreateModal(false);
      setCreateForm({
        customer: '',
        requesterName: '',
        requesterEmail: '',
        subject: '',
        description: '',
        category: 'General',
        queue: 'General',
        priority: 'medium',
        assignedTo: '',
      });
      await fetchTickets();
      if (res.data?._id) fetchTicketDetail(res.data._id);
    } catch (err) {
      console.error('Failed to create ticket', err);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyMsg.trim() || !selectedTicket) return;
    try {
      await apiClient.post(`/tickets/${selectedTicket._id}/messages`, {
        message: replyMsg,
        isInternal: isInternalNote,
        senderType: 'agent',
      });
      setReplyMsg('');
      setIsInternalNote(false);
      await fetchTicketDetail(selectedTicket._id);
      await fetchTickets();
    } catch (err) {
      console.error('Failed to send reply', err);
    }
  };

  const handleUpdateTicket = async (id: string, updates: Record<string, any>) => {
    try {
      await apiClient.put(`/tickets/${id}`, updates);
      await fetchTickets();
      if (selectedTicket && selectedTicket._id === id) {
        await fetchTicketDetail(id);
      }
    } catch (err) {
      console.error('Failed to update ticket', err);
    }
  };

  const handleEscalateTicket = async (id: string) => {
    try {
      await apiClient.post(`/tickets/${id}/escalate`, { reason: 'Escalated from Support Desk' });
      await fetchTickets();
      await fetchTicketDetail(id);
    } catch (err) {
      console.error('Failed to escalate ticket', err);
    }
  };

  const handleReopenTicket = async (id: string) => {
    try {
      await apiClient.post(`/tickets/${id}/reopen`, { reason: 'Reopened by agent' });
      await fetchTickets();
      await fetchTicketDetail(id);
    } catch (err) {
      console.error('Failed to reopen ticket', err);
    }
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedTicket) return;
    const formData = new FormData();
    formData.append('file', file);
    try {
      await apiClient.post(`/tickets/${selectedTicket._id}/attachments`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      await fetchTicketDetail(selectedTicket._id);
    } catch (err) {
      console.error('Failed to upload attachment', err);
    }
  };

  const handleSubmitCsat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;
    try {
      await apiClient.post(`/tickets/${selectedTicket._id}/csat`, {
        rating: csatRating,
        comment: csatComment,
      });
      setCsatComment('');
      await fetchTicketDetail(selectedTicket._id);
    } catch (err) {
      console.error('Failed to submit CSAT', err);
    }
  };

  const handleScanBreaches = async () => {
    try {
      await apiClient.post('/tickets/escalate-breached');
      await fetchTickets();
      if (selectedTicket) await fetchTicketDetail(selectedTicket._id);
    } catch (err) {
      console.error('SLA breach scan failed', err);
    }
  };

  const handleCreateSlaPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/tickets/sla-policies', slaForm);
      setSlaForm({ name: '', priority: 'medium', firstResponseMinutes: 240, resolutionMinutes: 1440, escalationEnabled: true });
      fetchSlaPolicies();
    } catch (err) {
      console.error('Failed to create SLA policy', err);
    }
  };

  const handleDeleteSlaPolicy = async (policyId: string) => {
    try {
      await apiClient.delete(`/tickets/sla-policies/${policyId}`);
      fetchSlaPolicies();
    } catch (err) {
      console.error('Failed to delete SLA policy', err);
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'open':
      case 'reopened':
        return <FiAlertCircle className="text-orange-500" />;
      case 'in_progress':
      case 'waiting_on_customer':
        return <FiClock className="text-blue-500" />;
      case 'escalated':
        return <FiAlertTriangle className="text-red-600" />;
      case 'resolved':
        return <FiCheckCircle className="text-green-500" />;
      case 'closed':
        return <FiCheckCircle className="text-gray-500" />;
      default:
        return <FiAlertCircle className="text-gray-500" />;
    }
  };

  const getPriorityBadge = (priority: string) => {
    switch (priority) {
      case 'urgent':
        return 'bg-red-100 text-red-700';
      case 'high':
        return 'bg-orange-100 text-orange-700';
      case 'medium':
        return 'bg-blue-100 text-blue-700';
      default:
        return 'bg-gray-100 text-gray-700';
    }
  };

  return (
    <div className="p-6 max-w-[1440px] mx-auto min-h-[90vh]">
      {/* Header */}
      <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6 rounded-2xl shadow-lg mb-5 flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="m-0 mb-1 text-2xl font-bold">Support & Service Desk</h1>
          <p className="m-0 text-sm opacity-90">Queues, SLA tracking, internal notes, escalations, CSAT & performance</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleScanBreaches}
            className="bg-white/15 hover:bg-white/25 text-white px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition"
          >
            <FiAlertTriangle /> Scan SLA Breaches
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="bg-white text-brand-primary px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-gray-100 transition"
          >
            <FiPlus /> New Ticket
          </button>
        </div>
      </div>

      {/* Main View Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div className="flex gap-2 bg-white p-1.5 rounded-xl border border-gray-200 shadow-sm">
          <button
            onClick={() => setActiveTab('tickets')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${activeTab === 'tickets' ? 'bg-brand-primary text-white' : 'text-gray-600 hover:bg-gray-100'}`}
          >
            <FiMessageSquare /> Tickets & Queues
          </button>
          <button
            onClick={() => setActiveTab('sla')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${activeTab === 'sla' ? 'bg-brand-primary text-white' : 'text-gray-600 hover:bg-gray-100'}`}
          >
            <FiShield /> SLA Policies
          </button>
          <button
            onClick={() => setActiveTab('performance')}
            className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 ${activeTab === 'performance' ? 'bg-brand-primary text-white' : 'text-gray-600 hover:bg-gray-100'}`}
          >
            <FiBarChart2 /> Performance Dashboard
          </button>
        </div>

        {activeTab === 'tickets' && (
          <div className="flex flex-wrap gap-2">
            {(['all', 'mine', 'unassigned', 'team'] as const).map((q) => (
              <button
                key={q}
                onClick={() => setQueueScope(q)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize border ${
                  queueScope === q ? 'bg-brand-primary/10 border-brand-primary text-brand-primary' : 'bg-white border-gray-200 text-gray-600'
                }`}
              >
                {q === 'all' ? 'All Tickets' : q === 'mine' ? 'My Queue' : q === 'team' ? 'Team Queue' : 'Unassigned'}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* TAB 1: TICKETS */}
      {activeTab === 'tickets' && (
        <div className="flex flex-col lg:flex-row gap-5 min-h-[640px]">
          {/* Left Column: Ticket List */}
          <div className="w-full lg:w-[360px] bg-white rounded-2xl shadow-sm border border-gray-200 flex flex-col overflow-hidden">
            <div className="p-3.5 border-b border-gray-100 bg-gray-50 space-y-2.5">
              <div className="relative">
                <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-brand-primary bg-white"
                  placeholder="Search ticket #, subject, email..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
                >
                  <option value="all">All Statuses</option>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                  ))}
                </select>
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white"
                >
                  <option value="all">All Priorities</option>
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto max-h-[620px]">
              {loading ? (
                <div className="p-8 text-center text-gray-400 text-sm">Loading tickets...</div>
              ) : tickets.length === 0 ? (
                <div className="p-8 text-center text-gray-400 text-sm">No tickets in this queue</div>
              ) : (
                tickets.map((ticket) => (
                  <div
                    key={ticket._id}
                    onClick={() => fetchTicketDetail(ticket._id)}
                    className={`p-3.5 border-b border-gray-100 cursor-pointer transition ${
                      selectedTicket?._id === ticket._id
                        ? 'bg-brand-primary/5 border-l-4 border-l-brand-primary'
                        : 'hover:bg-gray-50 border-l-4 border-l-transparent'
                    }`}
                  >
                    <div className="flex justify-between items-start gap-2 mb-1">
                      <span className="text-[11px] font-bold text-brand-primary">{ticket.ticketNumber}</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${getPriorityBadge(ticket.priority)}`}>
                        {ticket.priority}
                      </span>
                    </div>
                    <h4 className="font-bold text-gray-800 text-sm truncate m-0">{ticket.subject}</h4>
                    <div className="flex justify-between items-center mt-2 text-xs text-gray-500">
                      <span className="truncate max-w-[160px]">{ticket.customer?.name || ticket.requesterEmail || 'Customer'}</span>
                      <span className="flex items-center gap-1 font-semibold capitalize">
                        {getStatusIcon(ticket.status)} {ticket.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right Column: Ticket Detail & Conversation */}
          <div className="flex-1 bg-white rounded-2xl shadow-sm border border-gray-200 flex flex-col overflow-hidden">
            {selectedTicket ? (
              <>
                <div className="p-5 border-b border-gray-100 bg-gray-50 space-y-3">
                  <div className="flex flex-wrap justify-between items-start gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="text-xs font-bold px-2 py-0.5 rounded bg-gray-200 text-gray-700">{selectedTicket.ticketNumber}</span>
                        <span className={`text-xs font-bold px-2 py-0.5 rounded capitalize ${getPriorityBadge(selectedTicket.priority)}`}>
                          {selectedTicket.priority}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">{selectedTicket.category || 'General'}</span>
                        <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">{selectedTicket.channel || 'web_portal'}</span>
                      </div>
                      <h2 className="text-lg font-bold text-gray-800 m-0">{selectedTicket.subject}</h2>
                      <p className="text-xs text-gray-500 mt-1 mb-0">
                        Customer: <strong>{selectedTicket.customer?.name || selectedTicket.requesterName}</strong> ({selectedTicket.customer?.email || selectedTicket.requesterEmail})
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2 items-center">
                      <select
                        value={selectedTicket.status}
                        onChange={(e) => handleUpdateTicket(selectedTicket._id, { status: e.target.value })}
                        className="text-xs font-bold border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white capitalize"
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                        ))}
                      </select>

                      <select
                        value={selectedTicket.assignedTo?._id || ''}
                        onChange={(e) => handleUpdateTicket(selectedTicket._id, { assignedTo: e.target.value || null })}
                        className="text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white"
                      >
                        <option value="">Unassigned</option>
                        {agents.map((a) => (
                          <option key={a._id} value={a._id}>{a.name}</option>
                        ))}
                      </select>

                      {selectedTicket.status !== 'escalated' && selectedTicket.status !== 'closed' && (
                        <button
                          onClick={() => handleEscalateTicket(selectedTicket._id)}
                          className="px-2.5 py-1.5 text-xs bg-red-50 text-red-700 font-bold rounded-lg hover:bg-red-100 flex items-center gap-1"
                        >
                          <FiAlertTriangle /> Escalate
                        </button>
                      )}

                      {(selectedTicket.status === 'resolved' || selectedTicket.status === 'closed') && (
                        <button
                          onClick={() => handleReopenTicket(selectedTicket._id)}
                          className="px-2.5 py-1.5 text-xs bg-amber-50 text-amber-700 font-bold rounded-lg hover:bg-amber-100 flex items-center gap-1"
                        >
                          <FiRefreshCw /> Reopen
                        </button>
                      )}
                    </div>
                  </div>

                  {/* SLA Strip */}
                  {selectedTicket.sla && (
                    <div className="flex flex-wrap gap-4 text-xs pt-2 border-t border-gray-200/70">
                      <span className={selectedTicket.sla.firstResponseBreached ? 'text-red-600 font-bold' : 'text-gray-600'}>
                        First Response:{' '}
                        {selectedTicket.firstResponseAt
                          ? `${selectedTicket.firstResponseMinutes}m (${selectedTicket.sla.firstResponseBreached ? 'Breached' : 'Met'})`
                          : selectedTicket.sla.firstResponseDueAt
                          ? `Due ${new Date(selectedTicket.sla.firstResponseDueAt).toLocaleString()}`
                          : 'N/A'}
                      </span>
                      <span className={selectedTicket.sla.resolutionBreached ? 'text-red-600 font-bold' : 'text-gray-600'}>
                        Resolution:{' '}
                        {selectedTicket.resolvedAt
                          ? `${selectedTicket.resolutionMinutes}m (${selectedTicket.sla.resolutionBreached ? 'Breached' : 'Met'})`
                          : selectedTicket.sla.resolutionDueAt
                          ? `Due ${new Date(selectedTicket.sla.resolutionDueAt).toLocaleString()}`
                          : 'N/A'}
                      </span>
                      {selectedTicket.reopenCount > 0 && (
                        <span className="text-amber-700 font-semibold">Reopened {selectedTicket.reopenCount}x</span>
                      )}
                    </div>
                  )}
                </div>

                {/* Conversation & Suggested KB */}
                <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
                  <div className="flex-1 overflow-y-auto p-5 bg-gray-50/40 space-y-4 max-h-[420px]">
                    {/* Original Description */}
                    <div className="flex flex-col items-start max-w-[85%]">
                      <div className="text-xs text-gray-500 mb-1">
                        {selectedTicket.customer?.name || 'Customer'} • {new Date(selectedTicket.createdAt).toLocaleString()}
                      </div>
                      <div className="bg-white border border-gray-200 text-gray-800 p-3.5 rounded-2xl rounded-tl-sm shadow-sm text-sm whitespace-pre-line">
                        {selectedTicket.description}
                      </div>
                    </div>

                    {/* Attachments */}
                    {selectedTicket.attachments?.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {selectedTicket.attachments.map((att: any, i: number) => (
                          <a
                            key={i}
                            href={att.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs text-brand-primary font-semibold hover:bg-gray-50"
                          >
                            <FiPaperclip /> {att.name}
                          </a>
                        ))}
                      </div>
                    )}

                    {/* Messages */}
                    {selectedTicket.messages?.map((msg: any, idx: number) => {
                      const isInternal = Boolean(msg.isInternal);
                      const isCustomer = msg.senderType === 'customer' || msg.senderType === 'email';
                      return (
                        <div
                          key={idx}
                          className={`flex flex-col max-w-[85%] ${!isCustomer && !isInternal ? 'ml-auto items-end' : 'items-start'}`}
                        >
                          <div className="text-xs text-gray-500 mb-1 flex items-center gap-1.5">
                            {isInternal && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">
                                <FiLock size={10} /> INTERNAL NOTE
                              </span>
                            )}
                            <span>{msg.senderName || msg.sender?.name || 'Agent'}</span>
                            <span className="opacity-60">{new Date(msg.createdAt).toLocaleString()}</span>
                          </div>
                          <div
                            className={`p-3.5 rounded-2xl shadow-sm text-sm whitespace-pre-line ${
                              isInternal
                                ? 'bg-amber-50 border border-amber-200 text-amber-950'
                                : isCustomer
                                ? 'bg-white border border-gray-200 text-gray-800 rounded-tl-sm'
                                : 'bg-brand-primary text-white rounded-tr-sm'
                            }`}
                          >
                            {msg.message}
                          </div>
                        </div>
                      );
                    })}

                    {/* CSAT Widget when Resolved / Closed */}
                    {(selectedTicket.status === 'resolved' || selectedTicket.status === 'closed') && (
                      <div className="bg-white border border-gray-200 rounded-xl p-4 mt-4">
                        {selectedTicket.csat?.rating ? (
                          <div className="flex items-center justify-between text-sm">
                            <span className="font-bold text-gray-700 flex items-center gap-1.5">
                              <FiStar className="text-amber-500" /> CSAT Rating: {selectedTicket.csat.rating}/5
                            </span>
                            {selectedTicket.csat.comment && (
                              <span className="text-gray-500 italic">"{selectedTicket.csat.comment}"</span>
                            )}
                          </div>
                        ) : (
                          <form onSubmit={handleSubmitCsat} className="space-y-2">
                            <div className="text-xs font-bold text-gray-700">Record Customer Satisfaction (CSAT)</div>
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={csatRating}
                                onChange={(e) => setCsatRating(Number(e.target.value))}
                                className="text-xs border border-gray-200 rounded-lg px-2 py-1.5"
                              >
                                {[5, 4, 3, 2, 1].map((n) => (
                                  <option key={n} value={n}>{n} Star{n > 1 ? 's' : ''}</option>
                                ))}
                              </select>
                              <input
                                value={csatComment}
                                onChange={(e) => setCsatComment(e.target.value)}
                                placeholder="Optional customer feedback..."
                                className="flex-1 text-xs border border-gray-200 rounded-lg px-2.5 py-1.5"
                              />
                              <button type="submit" className="px-3 py-1.5 bg-brand-primary text-white text-xs font-bold rounded-lg">
                                Save CSAT
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Suggested KB Articles */}
                  {suggestedArticles.length > 0 && (
                    <div className="w-full lg:w-64 border-t lg:border-t-0 lg:border-l border-gray-100 bg-white p-4 overflow-y-auto">
                      <h4 className="text-xs font-bold uppercase text-gray-500 flex items-center gap-1.5 mb-3 mt-0">
                        <FiBookOpen /> Suggested KB Articles
                      </h4>
                      <div className="space-y-2">
                        {suggestedArticles.map((art) => (
                          <div key={art._id} className="p-2.5 rounded-lg bg-gray-50 border border-gray-100 text-xs">
                            <div className="font-bold text-gray-800">{art.title}</div>
                            <div className="text-gray-500 mt-0.5">{art.category} • {art.visibility}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Reply Composer */}
                <div className="p-4 border-t border-gray-200 bg-white space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsInternalNote(false)}
                        className={`px-3 py-1 rounded-lg text-xs font-bold ${!isInternalNote ? 'bg-brand-primary text-white' : 'bg-gray-100 text-gray-600'}`}
                      >
                        Customer Reply
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsInternalNote(true)}
                        className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1 ${isInternalNote ? 'bg-amber-500 text-white' : 'bg-gray-100 text-gray-600'}`}
                      >
                        <FiLock size={11} /> Internal Note
                      </button>
                    </div>
                    <label className="cursor-pointer text-xs font-semibold text-gray-600 hover:text-brand-primary flex items-center gap-1">
                      <FiPaperclip /> Attach File
                      <input type="file" className="hidden" onChange={handleUploadAttachment} />
                    </label>
                  </div>
                  <form onSubmit={handleSendReply} className="flex gap-2">
                    <input
                      type="text"
                      value={replyMsg}
                      onChange={(e) => setReplyMsg(e.target.value)}
                      placeholder={isInternalNote ? 'Write an internal note (hidden from customer)...' : 'Type your customer-facing reply...'}
                      className={`flex-1 border rounded-lg px-3.5 py-2.5 text-sm outline-none ${
                        isInternalNote ? 'border-amber-300 bg-amber-50/40 focus:border-amber-500' : 'border-gray-200 focus:border-brand-primary'
                      }`}
                    />
                    <button
                      type="submit"
                      disabled={!replyMsg.trim()}
                      className="bg-brand-primary text-white px-5 rounded-lg font-bold text-sm flex items-center gap-1.5 hover:bg-brand-primary-dark transition disabled:opacity-50"
                    >
                      <FiSend /> {isInternalNote ? 'Add Note' : 'Send'}
                    </button>
                  </form>
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-gray-400 p-10">
                <FiMessageSquare className="text-5xl mb-3 opacity-25" />
                <h3 className="text-lg font-bold mb-1">No Ticket Selected</h3>
                <p className="text-sm text-center">Select a ticket from a queue or create a new ticket.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SLA POLICIES */}
      {activeTab === 'sla' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateSlaPolicy} className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3 h-fit">
            <h3 className="text-base font-bold text-gray-800 m-0">Create SLA Policy</h3>
            <input
              required
              placeholder="Policy Name (e.g. Enterprise Urgent)"
              value={slaForm.name}
              onChange={(e) => setSlaForm({ ...slaForm, name: e.target.value })}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm"
            />
            <select
              value={slaForm.priority}
              onChange={(e) => setSlaForm({ ...slaForm, priority: e.target.value })}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm"
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>Priority: {p}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-gray-500">First Response (min)</label>
                <input
                  type="number"
                  min={1}
                  value={slaForm.firstResponseMinutes}
                  onChange={(e) => setSlaForm({ ...slaForm, firstResponseMinutes: Number(e.target.value) })}
                  className="w-full p-2 border border-gray-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-gray-500">Resolution (min)</label>
                <input
                  type="number"
                  min={1}
                  value={slaForm.resolutionMinutes}
                  onChange={(e) => setSlaForm({ ...slaForm, resolutionMinutes: Number(e.target.value) })}
                  className="w-full p-2 border border-gray-200 rounded-lg text-sm"
                />
              </div>
            </div>
            <button type="submit" className="w-full py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold">
              Save SLA Policy
            </button>
          </form>

          <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
            <h3 className="text-base font-bold text-gray-800 mt-0 mb-4">Active SLA Policies</h3>
            {slaPolicies.length === 0 ? (
              <p className="text-sm text-gray-400">No custom SLA policies configured yet. Default priority SLAs apply automatically.</p>
            ) : (
              <div className="space-y-3">
                {slaPolicies.map((p) => (
                  <div key={p._id} className="flex items-center justify-between p-3.5 rounded-xl border border-gray-100 bg-gray-50">
                    <div>
                      <div className="font-bold text-gray-800 text-sm flex items-center gap-2">
                        {p.name}
                        <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold ${getPriorityBadge(p.priority)}`}>{p.priority}</span>
                      </div>
                      <div className="text-xs text-gray-500 mt-1">
                        First Response: {p.firstResponseMinutes}m • Resolution: {p.resolutionMinutes}m
                      </div>
                    </div>
                    <button onClick={() => handleDeleteSlaPolicy(p._id)} className="text-gray-400 hover:text-red-500 p-1.5">
                      <FiTrash2 />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PERFORMANCE DASHBOARD */}
      {activeTab === 'performance' && performance && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">Total Tickets</div>
              <div className="text-2xl font-bold text-gray-800 mt-1">{performance.total}</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">Avg First Response</div>
              <div className="text-2xl font-bold text-blue-600 mt-1">{performance.avgFirstResponseMinutes}m</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">Avg Resolution</div>
              <div className="text-2xl font-bold text-indigo-600 mt-1">{performance.avgResolutionMinutes}m</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">SLA Compliance</div>
              <div className="text-2xl font-bold text-green-600 mt-1">{performance.slaComplianceRate}%</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">CSAT Average ({performance.csatCount})</div>
              <div className="text-2xl font-bold text-amber-500 mt-1">{performance.csatAverage || '—'} / 5</div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
              <h3 className="text-base font-bold text-gray-800 mt-0 mb-3">Tickets by Category</h3>
              <div className="space-y-2">
                {performance.byCategory?.map((c: any) => (
                  <div key={c.category} className="flex justify-between text-sm py-1.5 border-b border-gray-100">
                    <span className="text-gray-700">{c.category}</span>
                    <span className="font-bold text-gray-900">{c.count}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
              <h3 className="text-base font-bold text-gray-800 mt-0 mb-3">Agent Workload</h3>
              <div className="space-y-2">
                {performance.byAgent?.length === 0 ? (
                  <p className="text-sm text-gray-400">No assigned agent metrics yet.</p>
                ) : (
                  performance.byAgent?.map((a: any) => (
                    <div key={a.agentId} className="flex justify-between text-sm py-1.5 border-b border-gray-100">
                      <span className="text-gray-700">{a.name}</span>
                      <span className="font-bold text-gray-900">{a.resolved} resolved / {a.total} total</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CREATE TICKET MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateTicket} className="bg-white rounded-2xl p-6 w-full max-w-lg space-y-3 shadow-xl">
            <h2 className="text-lg font-bold text-gray-800 m-0">Create Support Ticket</h2>
            <select
              value={createForm.customer}
              onChange={(e) => setCreateForm({ ...createForm, customer: e.target.value })}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm"
            >
              <option value="">-- Select Existing Customer (or enter email below) --</option>
              {customers.map((c) => (
                <option key={c._id} value={c._id}>{c.name} ({c.email})</option>
              ))}
            </select>
            {!createForm.customer && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Requester Name"
                  value={createForm.requesterName}
                  onChange={(e) => setCreateForm({ ...createForm, requesterName: e.target.value })}
                  className="p-2.5 border border-gray-200 rounded-lg text-sm"
                />
                <input
                  required
                  type="email"
                  placeholder="Requester Email *"
                  value={createForm.requesterEmail}
                  onChange={(e) => setCreateForm({ ...createForm, requesterEmail: e.target.value })}
                  className="p-2.5 border border-gray-200 rounded-lg text-sm"
                />
              </div>
            )}
            <input
              required
              placeholder="Subject *"
              value={createForm.subject}
              onChange={(e) => setCreateForm({ ...createForm, subject: e.target.value })}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm"
            />
            <textarea
              required
              placeholder="Description *"
              value={createForm.description}
              onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm h-24"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={createForm.category}
                onChange={(e) => setCreateForm({ ...createForm, category: e.target.value })}
                className="p-2 border border-gray-200 rounded-lg text-sm"
              >
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select
                value={createForm.queue}
                onChange={(e) => setCreateForm({ ...createForm, queue: e.target.value })}
                className="p-2 border border-gray-200 rounded-lg text-sm"
              >
                {QUEUES.map((q) => <option key={q} value={q}>Queue: {q}</option>)}
              </select>
              <select
                value={createForm.priority}
                onChange={(e) => setCreateForm({ ...createForm, priority: e.target.value })}
                className="p-2 border border-gray-200 rounded-lg text-sm capitalize"
              >
                {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <select
              value={createForm.assignedTo}
              onChange={(e) => setCreateForm({ ...createForm, assignedTo: e.target.value })}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm"
            >
              <option value="">Unassigned</option>
              {agents.map((a) => (
                <option key={a._id} value={a._id}>{a.name}</option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreateModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">
                Create Ticket
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
