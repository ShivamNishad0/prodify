'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  FiMail,
  FiPlus,
  FiTrash2,
  FiSend,
  FiPlay,
  FiClock,
  FiMessageSquare,
  FiPhone,
  FiShield,
  FiBarChart2,
  FiUsers,
} from 'react-icons/fi';
import apiClient from '@/core/api/client';

export default function EmailTemplates() {
  const [activeTab, setActiveTab] = useState<'campaigns' | 'templates' | 'omnichannel' | 'consent' | 'analytics'>('campaigns');

  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [communications, setCommunications] = useState<any[]>([]);
  const [consents, setConsents] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [sendModal, setSendModal] = useState<{ isOpen: boolean; template: any }>({ isOpen: false, template: null });
  const [form, setForm] = useState({ name: '', subject: '', body: '', category: 'marketing', variables: '' });

  const [showCampaignModal, setShowCampaignModal] = useState(false);
  const [audiencePreviewCount, setAudiencePreviewCount] = useState<number | null>(null);
  const [campaignForm, setCampaignForm] = useState({
    name: '',
    type: 'email',
    targetModel: 'Customer',
    segment: '',
    tags: '',
    triggerType: 'manual',
    scheduledAt: '',
    template: '',
    subject: '',
    body: '',
    dripDelayDays: '2',
    dripSubject: '',
    dripBody: '',
  });

  const [omniForm, setOmniForm] = useState({
    channel: 'whatsapp',
    to: '',
    message: '',
    durationSeconds: '60',
    outcome: 'Connected',
  });

  const [consentForm, setConsentForm] = useState({
    email: '',
    phone: '',
    emailOptIn: true,
    whatsappOptIn: true,
    smsOptIn: true,
    callOptIn: true,
    bounced: false,
  });

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [campRes, tplRes, commRes, consRes, anaRes] = await Promise.all([
        apiClient.get('/campaigns').catch(() => ({ data: [] })),
        apiClient.get('/email-templates').catch(() => ({ data: [] })),
        apiClient.get('/campaigns/communications').catch(() => ({ data: [] })),
        apiClient.get('/campaigns/consents').catch(() => ({ data: [] })),
        apiClient.get('/campaigns/analytics/summary').catch(() => ({ data: null })),
      ]);
      setCampaigns(Array.isArray(campRes.data) ? campRes.data : []);
      setTemplates(Array.isArray(tplRes.data) ? tplRes.data : []);
      setCommunications(Array.isArray(commRes.data) ? commRes.data : []);
      setConsents(Array.isArray(consRes.data) ? consRes.data : []);
      setAnalytics(anaRes.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const vars = form.variables.split(',').map((v) => v.trim()).filter(Boolean);
      await apiClient.post('/email-templates', { ...form, variables: vars });
      setShowTemplateModal(false);
      setForm({ name: '', subject: '', body: '', category: 'marketing', variables: '' });
      fetchAll();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    try {
      await apiClient.delete(`/email-templates/${id}`);
      fetchAll();
    } catch (err) {
      console.error(err);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const formData = new FormData(e.target as HTMLFormElement);
    const to = formData.get('to') as string;
    const contextObj: any = {};
    sendModal.template.variables?.forEach((v: string) => {
      const val = formData.get(`var_${v}`) as string;
      if (val) contextObj[v.replace(/[{}]/g, '')] = val;
    });
    try {
      await apiClient.post('/email-templates/send', {
        templateId: sendModal.template._id,
        to,
        context: contextObj,
      });
      setSendModal({ isOpen: false, template: null });
    } catch (err) {
      console.error(err);
    }
  };

  const handlePreviewAudience = async () => {
    try {
      const res = await apiClient.post('/campaigns/audience-preview', {
        targetModel: campaignForm.targetModel,
        segment: campaignForm.segment || undefined,
        tags: campaignForm.tags ? campaignForm.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
      });
      setAudiencePreviewCount(res.data?.count ?? 0);
    } catch {
      setAudiencePreviewCount(null);
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const dripSteps =
        campaignForm.type === 'drip' && campaignForm.dripBody
          ? [
              {
                stepOrder: 1,
                delayDays: 0,
                channel: 'email',
                subject: campaignForm.subject || campaignForm.name,
                body: campaignForm.body,
                condition: 'always',
              },
              {
                stepOrder: 2,
                delayDays: Number(campaignForm.dripDelayDays) || 2,
                channel: 'email',
                subject: campaignForm.dripSubject || `Follow-up: ${campaignForm.subject}`,
                body: campaignForm.dripBody,
                condition: 'if_not_opened',
              },
            ]
          : [];

      await apiClient.post('/campaigns', {
        name: campaignForm.name,
        type: campaignForm.type,
        scheduledAt: campaignForm.scheduledAt || null,
        template: campaignForm.template || null,
        subject: campaignForm.subject,
        body: campaignForm.body,
        dripSteps,
        audience: {
          targetModel: campaignForm.targetModel,
          segment: campaignForm.segment,
          tags: campaignForm.tags ? campaignForm.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
        },
        trigger: { type: campaignForm.triggerType },
      });
      setShowCampaignModal(false);
      setAudiencePreviewCount(null);
      fetchAll();
    } catch (err) {
      console.error('Failed to create campaign', err);
    }
  };

  const handleExecuteCampaign = async (id: string) => {
    try {
      await apiClient.post(`/campaigns/${id}/execute`);
      fetchAll();
    } catch (err) {
      console.error('Failed to execute campaign', err);
    }
  };

  const handleRunScheduled = async () => {
    try {
      await apiClient.post('/campaigns/run-scheduled');
      fetchAll();
    } catch (err) {
      console.error('Failed to run scheduled campaigns', err);
    }
  };

  const handleOmniSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (omniForm.channel === 'whatsapp') {
        await apiClient.post('/campaigns/send-whatsapp', { to: omniForm.to, message: omniForm.message });
      } else if (omniForm.channel === 'sms') {
        await apiClient.post('/campaigns/send-sms', { to: omniForm.to, message: omniForm.message });
      } else {
        await apiClient.post('/campaigns/log-call', {
          to: omniForm.to,
          notes: omniForm.message,
          durationSeconds: Number(omniForm.durationSeconds) || 0,
          outcome: omniForm.outcome,
        });
      }
      setOmniForm({ ...omniForm, to: '', message: '' });
      fetchAll();
    } catch (err) {
      console.error('Omnichannel send failed', err);
    }
  };

  const handleSaveConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/campaigns/consents', {
        email: consentForm.email,
        phone: consentForm.phone,
        bounced: consentForm.bounced,
        channels: {
          email: consentForm.emailOptIn,
          whatsapp: consentForm.whatsappOptIn,
          sms: consentForm.smsOptIn,
          call: consentForm.callOptIn,
        },
      });
      setConsentForm({ email: '', phone: '', emailOptIn: true, whatsappOptIn: true, smsOptIn: true, callOptIn: true, bounced: false });
      fetchAll();
    } catch (err) {
      console.error('Failed to update consent', err);
    }
  };

  return (
    <div className="p-6 max-w-[1440px] mx-auto min-h-[90vh]">
      <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6 rounded-2xl shadow-lg mb-5 flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="m-0 mb-1 text-2xl font-bold">Marketing Automation & Omnichannel</h1>
          <p className="m-0 text-sm opacity-90">Email/drip campaigns, WhatsApp, SMS, calls, consent & analytics</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={handleRunScheduled} className="bg-white/15 hover:bg-white/25 text-white px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-1.5">
            <FiClock /> Run Scheduled
          </button>
          <button onClick={() => setShowTemplateModal(true)} className="bg-white/20 hover:bg-white/30 text-white px-3.5 py-2.5 rounded-xl text-sm font-bold flex items-center gap-1.5">
            <FiPlus /> New Template
          </button>
          <button onClick={() => setShowCampaignModal(true)} className="bg-white text-brand-primary px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-1.5 hover:bg-gray-100">
            <FiPlus /> New Campaign
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 bg-white p-1.5 rounded-xl border border-gray-200 shadow-sm w-fit mb-5">
        <button onClick={() => setActiveTab('campaigns')} className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${activeTab === 'campaigns' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}>
          <FiSend /> Campaigns & Drip
        </button>
        <button onClick={() => setActiveTab('templates')} className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${activeTab === 'templates' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}>
          <FiMail /> Email Templates
        </button>
        <button onClick={() => setActiveTab('omnichannel')} className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${activeTab === 'omnichannel' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}>
          <FiMessageSquare /> WhatsApp / SMS / Calls
        </button>
        <button onClick={() => setActiveTab('consent')} className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${activeTab === 'consent' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}>
          <FiShield /> Consent & Opt-Outs
        </button>
        <button onClick={() => setActiveTab('analytics')} className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${activeTab === 'analytics' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}>
          <FiBarChart2 /> Analytics
        </button>
      </div>

      {/* TAB 1: CAMPAIGNS */}
      {activeTab === 'campaigns' && (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-500">
                <th className="p-4">Campaign</th>
                <th className="p-4">Type / Trigger</th>
                <th className="p-4">Audience</th>
                <th className="p-4">Status</th>
                <th className="p-4">Sent / Open / Click</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="p-8 text-center text-gray-400">Loading campaigns...</td></tr>
              ) : campaigns.length === 0 ? (
                <tr><td colSpan={6} className="p-8 text-center text-gray-400">No campaigns created yet.</td></tr>
              ) : (
                campaigns.map((c) => (
                  <tr key={c._id} className="border-b border-gray-100 hover:bg-gray-50/50">
                    <td className="p-4 font-bold text-gray-800 text-sm">{c.name}</td>
                    <td className="p-4 text-xs text-gray-600 capitalize">{c.type} • {c.trigger?.type?.replace(/_/g, ' ')}</td>
                    <td className="p-4 text-xs text-gray-600">{c.audience?.targetModel} {c.audience?.segment ? `(${c.audience.segment})` : ''}</td>
                    <td className="p-4"><span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-gray-100 text-gray-700 capitalize">{c.status}</span></td>
                    <td className="p-4 text-xs font-semibold text-gray-700">
                      {c.stats?.sent || 0} sent • {c.stats?.opened || 0} open • {c.stats?.clicked || 0} click
                    </td>
                    <td className="p-4 text-right space-x-2">
                      <button onClick={() => handleExecuteCampaign(c._id)} className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-xs font-bold rounded hover:bg-emerald-100 inline-flex items-center gap-1">
                        <FiPlay size={11} /> Execute
                      </button>
                      <button
                        onClick={async () => { await apiClient.delete(`/campaigns/${c._id}`); fetchAll(); }}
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

      {/* TAB 2: EMAIL TEMPLATES */}
      {activeTab === 'templates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {templates.map((t) => (
            <div key={t._id} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm flex flex-col justify-between space-y-3">
              <div>
                <div className="flex justify-between items-start mb-2">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-brand-primary/10 text-brand-primary capitalize">{t.category}</span>
                  <button onClick={() => handleDeleteTemplate(t._id)} className="text-gray-400 hover:text-red-500 p-1"><FiTrash2 size={14} /></button>
                </div>
                <h3 className="font-bold text-gray-800 text-base m-0">{t.name}</h3>
                <p className="text-xs text-gray-500 mt-1">Subject: {t.subject}</p>
              </div>
              <button onClick={() => setSendModal({ isOpen: true, template: t })} className="w-full py-2 bg-gray-100 hover:bg-brand-primary hover:text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5">
                <FiSend size={12} /> Send Test Email
              </button>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: OMNICHANNEL */}
      {activeTab === 'omnichannel' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleOmniSubmit} className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3 h-fit">
            <h3 className="text-base font-bold text-gray-800 m-0">Send Message / Log Call</h3>
            <select value={omniForm.channel} onChange={(e) => setOmniForm({ ...omniForm, channel: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm">
              <option value="whatsapp">WhatsApp Message</option>
              <option value="sms">SMS Message</option>
              <option value="call">Log Phone Call</option>
            </select>
            <input required placeholder="Phone Number (e.g. +919876543210) *" value={omniForm.to} onChange={(e) => setOmniForm({ ...omniForm, to: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            {omniForm.channel === 'call' && (
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min={0} placeholder="Duration (sec)" value={omniForm.durationSeconds} onChange={(e) => setOmniForm({ ...omniForm, durationSeconds: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                <input placeholder="Outcome" value={omniForm.outcome} onChange={(e) => setOmniForm({ ...omniForm, outcome: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              </div>
            )}
            <textarea required placeholder={omniForm.channel === 'call' ? 'Call notes...' : 'Message content...'} value={omniForm.message} onChange={(e) => setOmniForm({ ...omniForm, message: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm h-24" />
            <button type="submit" className="w-full py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold flex items-center justify-center gap-1.5">
              {omniForm.channel === 'call' ? <FiPhone /> : <FiMessageSquare />}
              {omniForm.channel === 'call' ? 'Log Call' : `Send ${omniForm.channel.toUpperCase()}`}
            </button>
          </form>

          <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
            <h3 className="text-base font-bold text-gray-800 mt-0 mb-3">Unified Communication History</h3>
            <div className="space-y-2.5 max-h-[500px] overflow-y-auto">
              {communications.length === 0 ? (
                <p className="text-sm text-gray-400">No communication logs yet.</p>
              ) : (
                communications.map((log) => (
                  <div key={log._id} className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex justify-between items-start gap-3 text-xs">
                    <div>
                      <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 font-bold uppercase mr-2">{log.channel}</span>
                      <strong className="text-gray-800">{log.to}</strong>
                      {log.subject && <span className="text-gray-600"> — {log.subject}</span>}
                      <p className="text-gray-600 mt-1 mb-0">{log.body}</p>
                    </div>
                    <span className="text-gray-400 whitespace-nowrap">{new Date(log.createdAt).toLocaleString()}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: CONSENT & OPT-OUTS */}
      {activeTab === 'consent' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleSaveConsent} className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3 h-fit">
            <h3 className="text-base font-bold text-gray-800 m-0">Manage Consent / Opt-Out</h3>
            <input type="email" placeholder="Email" value={consentForm.email} onChange={(e) => setConsentForm({ ...consentForm, email: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input placeholder="Phone" value={consentForm.phone} onChange={(e) => setConsentForm({ ...consentForm, phone: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <div className="grid grid-cols-2 gap-2 text-xs text-gray-700">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={consentForm.emailOptIn} onChange={(e) => setConsentForm({ ...consentForm, emailOptIn: e.target.checked })} /> Email Opt-In</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={consentForm.whatsappOptIn} onChange={(e) => setConsentForm({ ...consentForm, whatsappOptIn: e.target.checked })} /> WhatsApp Opt-In</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={consentForm.smsOptIn} onChange={(e) => setConsentForm({ ...consentForm, smsOptIn: e.target.checked })} /> SMS Opt-In</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={consentForm.bounced} onChange={(e) => setConsentForm({ ...consentForm, bounced: e.target.checked })} /> Mark Bounced</label>
            </div>
            <button type="submit" className="w-full py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold">Save Preference</button>
          </form>

          <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-2">
            <h3 className="text-base font-bold text-gray-800 mt-0 mb-3">Consent & Bounce Registry</h3>
            {consents.map((c) => (
              <div key={c._id} className="p-3 rounded-xl bg-gray-50 border border-gray-100 flex justify-between items-center text-xs">
                <div>
                  <strong>{c.email || c.phone}</strong>
                  <div className="text-gray-500 mt-0.5">
                    Email: {c.channels?.email ? 'In' : 'Out'} • WA: {c.channels?.whatsapp ? 'In' : 'Out'} • SMS: {c.channels?.sms ? 'In' : 'Out'}
                  </div>
                </div>
                {c.bounced && <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 font-bold">Bounced</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: ANALYTICS */}
      {activeTab === 'analytics' && analytics && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
            <div className="text-xs text-gray-500">Total Campaigns</div>
            <div className="text-2xl font-bold text-gray-800 mt-1">{analytics.totalCampaigns}</div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
            <div className="text-xs text-gray-500">Messages Sent</div>
            <div className="text-2xl font-bold text-blue-600 mt-1">{analytics.totalSent}</div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
            <div className="text-xs text-gray-500">Open Rate</div>
            <div className="text-2xl font-bold text-emerald-600 mt-1">{analytics.openRate}%</div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
            <div className="text-xs text-gray-500">Click Rate</div>
            <div className="text-2xl font-bold text-indigo-600 mt-1">{analytics.clickRate}%</div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
            <div className="text-xs text-gray-500">Bounce / Unsub</div>
            <div className="text-2xl font-bold text-red-600 mt-1">{analytics.bounceRate}% / {analytics.unsubscribeRate}%</div>
          </div>
        </div>
      )}

      {/* CREATE CAMPAIGN MODAL */}
      {showCampaignModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateCampaign} className="bg-white rounded-2xl p-6 w-full max-w-xl space-y-3 shadow-xl max-h-[88vh] overflow-y-auto">
            <h3 className="text-lg font-bold m-0">Create Marketing / Drip Campaign</h3>
            <input required placeholder="Campaign Name *" value={campaignForm.name} onChange={(e) => setCampaignForm({ ...campaignForm, name: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <div className="grid grid-cols-3 gap-2">
              <select value={campaignForm.type} onChange={(e) => setCampaignForm({ ...campaignForm, type: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="email">Email Blast</option>
                <option value="drip">Drip Sequence</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="sms">SMS</option>
              </select>
              <select value={campaignForm.triggerType} onChange={(e) => setCampaignForm({ ...campaignForm, triggerType: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="manual">Manual</option>
                <option value="scheduled">Scheduled</option>
                <option value="on_lead_created">On Lead Created</option>
                <option value="on_segment_join">On Segment Join</option>
              </select>
              <input type="datetime-local" value={campaignForm.scheduledAt} onChange={(e) => setCampaignForm({ ...campaignForm, scheduledAt: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-xs" />
            </div>

            <div className="p-3 rounded-xl bg-gray-50 border border-gray-100 space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold text-gray-600 uppercase flex items-center gap-1"><FiUsers /> Audience Conditions</span>
                <button type="button" onClick={handlePreviewAudience} className="text-xs font-bold text-brand-primary">
                  Preview Count {audiencePreviewCount !== null ? `(${audiencePreviewCount})` : ''}
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select value={campaignForm.targetModel} onChange={(e) => setCampaignForm({ ...campaignForm, targetModel: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs bg-white">
                  <option value="Customer">Customers</option>
                  <option value="Lead">Leads</option>
                  <option value="Contact">Contacts</option>
                </select>
                <input placeholder="Segment (e.g. VIP)" value={campaignForm.segment} onChange={(e) => setCampaignForm({ ...campaignForm, segment: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs bg-white" />
                <input placeholder="Tags (comma-sep)" value={campaignForm.tags} onChange={(e) => setCampaignForm({ ...campaignForm, tags: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs bg-white" />
              </div>
            </div>

            <input placeholder="Subject (use {{name}})" value={campaignForm.subject} onChange={(e) => setCampaignForm({ ...campaignForm, subject: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <textarea required placeholder="Message Body *" value={campaignForm.body} onChange={(e) => setCampaignForm({ ...campaignForm, body: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm h-24" />

            {campaignForm.type === 'drip' && (
              <div className="p-3 rounded-xl bg-indigo-50/50 border border-indigo-100 space-y-2">
                <div className="text-xs font-bold text-indigo-800">Step 2 (Follow-up if not opened)</div>
                <div className="grid grid-cols-3 gap-2">
                  <input type="number" min={1} placeholder="Delay Days" value={campaignForm.dripDelayDays} onChange={(e) => setCampaignForm({ ...campaignForm, dripDelayDays: e.target.value })} className="p-2 border border-gray-200 rounded-lg text-xs bg-white" />
                  <input placeholder="Follow-up Subject" value={campaignForm.dripSubject} onChange={(e) => setCampaignForm({ ...campaignForm, dripSubject: e.target.value })} className="col-span-2 p-2 border border-gray-200 rounded-lg text-xs bg-white" />
                </div>
                <textarea placeholder="Follow-up Body" value={campaignForm.dripBody} onChange={(e) => setCampaignForm({ ...campaignForm, dripBody: e.target.value })} className="w-full p-2 border border-gray-200 rounded-lg text-xs bg-white h-16" />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCampaignModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Save Campaign</button>
            </div>
          </form>
        </div>
      )}

      {/* CREATE TEMPLATE MODAL */}
      {showTemplateModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateTemplate} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0">Create Email Template</h3>
            <input required placeholder="Template Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input required placeholder="Subject *" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <input placeholder="Variables (e.g. name, invoiceNumber)" value={form.variables} onChange={(e) => setForm({ ...form, variables: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <textarea required placeholder="HTML / Text Body *" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm h-28" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowTemplateModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Save Template</button>
            </div>
          </form>
        </div>
      )}

      {/* SEND TEST MODAL */}
      {sendModal.isOpen && sendModal.template && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSendTest} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0">Send Test — {sendModal.template.name}</h3>
            <input required type="email" name="to" placeholder="Recipient Email *" className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            {sendModal.template.variables?.map((v: string) => (
              <input key={v} name={`var_${v}`} placeholder={`Value for ${v}`} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            ))}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSendModal({ isOpen: false, template: null })} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Send</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
