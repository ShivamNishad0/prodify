'use client';

import React, { useState, useEffect } from 'react';
import {
  DndContext,
  DragOverlay,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragStartEvent,
  DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  FiPlus, FiDollarSign, FiClock, FiActivity, FiX,
  FiCheck, FiAward, FiTarget, FiEdit2
} from 'react-icons/fi';
import apiClient from '@/core/api/client';
import DocumentManager from '@/features/documents/components/DocumentManager';

const DEFAULT_STAGES = [
  { key: 'prospecting', label: 'Prospecting', probability: 10, color: 'bg-blue-50 border-blue-200' },
  { key: 'qualification', label: 'Qualification', probability: 25, color: 'bg-indigo-50 border-indigo-200' },
  { key: 'proposal', label: 'Proposal', probability: 50, color: 'bg-purple-50 border-purple-200' },
  { key: 'negotiation', label: 'Negotiation', probability: 75, color: 'bg-orange-50 border-orange-200' },
  { key: 'closed_won', label: 'Closed Won', probability: 100, color: 'bg-green-50 border-green-200' },
  { key: 'closed_lost', label: 'Closed Lost', probability: 0, color: 'bg-red-50 border-red-200' },
];

const SortableDealItem = ({ deal, onClick }: { deal: any; onClick: () => void }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: deal._id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={onClick}
      className="bg-white p-3 rounded-lg shadow-sm border border-gray-200 mb-3 cursor-grab active:cursor-grabbing hover:shadow-md transition-shadow group"
    >
      <div className="flex items-start justify-between gap-2 mb-1">
        <div className="font-semibold text-gray-800 text-sm group-hover:text-brand-primary transition-colors">{deal.title}</div>
        {deal.approvalStatus === 'pending' && (
          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold whitespace-nowrap">Approval</span>
        )}
      </div>
      <div className="text-xs text-gray-500 mb-2">{deal.customer?.name || 'No Customer'}</div>
      <div className="flex justify-between items-center text-xs">
        <span className="font-bold text-gray-700">₹{(deal.value || 0).toLocaleString()}</span>
        <span className={`px-2 py-0.5 rounded-full ${deal.probability >= 50 ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
          {deal.probability ?? 10}%
        </span>
      </div>
    </div>
  );
};

export default function PipelineManagement() {
  const [pipelines, setPipelines] = useState<any[]>([]);
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>('');
  const [deals, setDeals] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({});
  const [customers, setCustomers] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [targets, setTargets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedDeal, setSelectedDeal] = useState<any>(null);

  // Modals
  const [showDealModal, setShowDealModal] = useState(false);
  const [editingDeal, setEditingDeal] = useState<any>(null);
  const [dealForm, setDealForm] = useState({
    title: '',
    customer: '',
    value: '',
    probability: '10',
    stage: 'prospecting',
    expectedCloseDate: '',
    discountPercent: '0',
    commissionRate: '5',
    assignedTo: '',
    competitorName: '',
    lostCategory: '',
    lostReason: '',
  });

  const [showTargetsModal, setShowTargetsModal] = useState(false);
  const [targetForm, setTargetForm] = useState({ name: '', targetAmount: '', commissionRate: '5', period: 'monthly' });
  const [showPipelineModal, setShowPipelineModal] = useState(false);
  const [newPipelineName, setNewPipelineName] = useState('');

  const [dealActivityType, setDealActivityType] = useState('call');
  const [dealActivityNote, setDealActivityNote] = useState('');

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const fetchData = async (pipelineId = selectedPipelineId) => {
    setLoading(true);
    try {
      const qs = pipelineId ? `?pipeline=${pipelineId}` : '';
      const [dealsRes, sumRes, pipesRes] = await Promise.all([
        apiClient.get(`/deals${qs}`),
        apiClient.get(`/deals/pipeline/summary${qs}`),
        apiClient.get('/pipelines'),
      ]);
      const pipeList = Array.isArray(pipesRes.data) ? pipesRes.data : [];
      setPipelines(pipeList);
      if (!pipelineId && pipeList.length > 0) {
        setSelectedPipelineId(pipeList[0]._id);
      }
      setDeals(Array.isArray(dealsRes.data) ? dealsRes.data : dealsRes.data?.data || []);
      setSummary(sumRes.data || {});
    } catch (err) {
      console.error('Failed to load pipeline data', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData('');
    Promise.all([
      apiClient.get('/customers').catch(() => ({ data: [] })),
      apiClient.get('/auth/users').catch(() => ({ data: [] })),
      apiClient.get('/pipelines/targets').catch(() => ({ data: [] })),
    ]).then(([cRes, uRes, tRes]) => {
      setCustomers(Array.isArray(cRes.data) ? cRes.data : []);
      setUsers(Array.isArray(uRes.data) ? uRes.data : []);
      setTargets(Array.isArray(tRes.data) ? tRes.data : []);
    });
  }, []);

  const currentPipeline = pipelines.find((p) => p._id === selectedPipelineId);
  const stages = (currentPipeline?.stages && currentPipeline.stages.length > 0) ? currentPipeline.stages : DEFAULT_STAGES;

  const openCreateDeal = () => {
    setEditingDeal(null);
    setDealForm({
      title: '',
      customer: '',
      value: '',
      probability: String(stages[0]?.probability ?? 10),
      stage: stages[0]?.key || 'prospecting',
      expectedCloseDate: '',
      discountPercent: '0',
      commissionRate: '5',
      assignedTo: '',
      competitorName: '',
      lostCategory: '',
      lostReason: '',
    });
    setShowDealModal(true);
  };

  const openEditDeal = (d: any) => {
    setEditingDeal(d);
    setDealForm({
      title: d.title || '',
      customer: d.customer?._id || d.customer || '',
      value: String(d.value ?? 0),
      probability: String(d.probability ?? 10),
      stage: d.stage || 'prospecting',
      expectedCloseDate: d.expectedCloseDate ? String(d.expectedCloseDate).slice(0, 10) : '',
      discountPercent: String(d.discountPercent ?? 0),
      commissionRate: String(d.commissionRate ?? 5),
      assignedTo: d.assignedTo?._id || d.assignedTo || '',
      competitorName: d.competitors?.[0]?.name || '',
      lostCategory: d.lostCategory || '',
      lostReason: d.lostReason || '',
    });
    setShowDealModal(true);
  };

  const handleSaveDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: any = {
        title: dealForm.title,
        customer: dealForm.customer || undefined,
        pipeline: selectedPipelineId || undefined,
        value: Number(dealForm.value) || 0,
        probability: Number(dealForm.probability) || 10,
        stage: dealForm.stage,
        expectedCloseDate: dealForm.expectedCloseDate || undefined,
        discountPercent: Number(dealForm.discountPercent) || 0,
        commissionRate: Number(dealForm.commissionRate) || 0,
        assignedTo: dealForm.assignedTo || undefined,
        competitors: dealForm.competitorName ? [{ name: dealForm.competitorName }] : [],
        lostCategory: dealForm.lostCategory,
        lostReason: dealForm.lostReason,
      };
      if (editingDeal) {
        await apiClient.put(`/deals/${editingDeal._id}`, payload);
      } else {
        await apiClient.post('/deals', payload);
      }
      setShowDealModal(false);
      fetchData(selectedPipelineId);
    } catch (err) {
      console.error('Failed to save deal', err);
    }
  };

  const handleApproveDeal = async (id: string, status: 'approved' | 'rejected') => {
    try {
      const res = await apiClient.post(`/deals/${id}/approve`, { status });
      setSelectedDeal(res.data);
      fetchData(selectedPipelineId);
    } catch (err) {
      console.error('Failed to update approval', err);
    }
  };

  const handleLogDealActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeal || !dealActivityNote.trim()) return;
    try {
      await apiClient.post(`/deals/${selectedDeal._id}/activities`, {
        type: dealActivityType,
        description: dealActivityNote.trim(),
      });
      setDealActivityNote('');
      alert('Deal activity logged!');
    } catch (err) {
      console.error('Failed to log deal activity', err);
    }
  };

  const handleCreatePipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPipelineName.trim()) return;
    try {
      const res = await apiClient.post('/pipelines', { name: newPipelineName.trim() });
      setNewPipelineName('');
      setShowPipelineModal(false);
      setSelectedPipelineId(res.data._id);
      fetchData(res.data._id);
    } catch (err) {
      console.error('Failed to create pipeline', err);
    }
  };

  const handleCreateTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const now = new Date();
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      await apiClient.post('/pipelines/targets', {
        name: targetForm.name,
        targetAmount: Number(targetForm.targetAmount) || 0,
        commissionRate: Number(targetForm.commissionRate) || 5,
        period: targetForm.period,
        startDate: new Date(now.getFullYear(), now.getMonth(), 1),
        endDate: end,
      });
      setTargetForm({ name: '', targetAmount: '', commissionRate: '5', period: 'monthly' });
      const tRes = await apiClient.get('/pipelines/targets');
      setTargets(Array.isArray(tRes.data) ? tRes.data : []);
    } catch (err) {
      console.error('Failed to create target', err);
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as string);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    if (!over) return;

    const dealId = active.id as string;
    const overId = over.id as string;
    let newStage = stages.some((s: any) => s.key === overId) ? overId : null;
    if (!newStage) {
      const overDeal = deals.find((d) => d._id === overId);
      if (overDeal) newStage = overDeal.stage;
    }

    const deal = deals.find((d) => d._id === dealId);
    if (deal && newStage && deal.stage !== newStage) {
      const targetStageObj = stages.find((s: any) => s.key === newStage);
      const nextProb = targetStageObj?.probability ?? deal.probability;

      setDeals((prev) => prev.map((d) => (d._id === dealId ? { ...d, stage: newStage, probability: nextProb } : d)));
      try {
        await apiClient.put(`/deals/${dealId}`, { stage: newStage, probability: nextProb });
        const sumRes = await apiClient.get(`/deals/pipeline/summary${selectedPipelineId ? `?pipeline=${selectedPipelineId}` : ''}`);
        setSummary(sumRes.data);
      } catch (err) {
        console.error('Failed to update deal stage', err);
        fetchData(selectedPipelineId);
      }
    }
  };

  const activeDeal = deals.find((d) => d._id === activeId);

  return (
    <div className="p-6 max-w-[1600px] mx-auto min-h-[90vh] flex flex-col">
      {/* Header & Forecasting Summary */}
      <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6 rounded-[15px] shadow-lg mb-6 flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="m-0 mb-2 text-[28px] font-bold">Sales Pipeline & Forecasting</h1>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedPipelineId}
              onChange={(e) => {
                setSelectedPipelineId(e.target.value);
                fetchData(e.target.value);
              }}
              className="bg-white/15 text-white text-xs font-bold px-3 py-1.5 rounded-lg outline-none"
            >
              {pipelines.map((p) => (
                <option key={p._id} value={p._id} className="text-gray-800">{p.name}</option>
              ))}
            </select>
            <button onClick={() => setShowPipelineModal(true)} className="text-xs bg-white/15 px-2.5 py-1.5 rounded-lg hover:bg-white/25">+ Pipeline</button>
            <button onClick={() => setShowTargetsModal(true)} className="text-xs bg-white/15 px-2.5 py-1.5 rounded-lg hover:bg-white/25 flex items-center gap-1">
              <FiTarget /> Targets & Commission
            </button>
            <button onClick={openCreateDeal} className="text-xs bg-white text-brand-primary font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 hover:bg-gray-100">
              <FiPlus /> New Opportunity
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <div className="bg-white/10 p-3 rounded-lg backdrop-blur-sm">
            <div className="text-[11px] opacity-80">Total Pipeline</div>
            <div className="text-lg font-bold">₹{(summary.totalValue || 0).toLocaleString()}</div>
          </div>
          <div className="bg-white/10 p-3 rounded-lg backdrop-blur-sm">
            <div className="text-[11px] opacity-80">Weighted Forecast</div>
            <div className="text-lg font-bold">₹{(summary.weightedForecast || 0).toLocaleString()}</div>
          </div>
          <div className="bg-white/10 p-3 rounded-lg backdrop-blur-sm">
            <div className="text-[11px] opacity-80">Win Rate</div>
            <div className="text-lg font-bold">{(summary.winRate || 0).toFixed(1)}%</div>
          </div>
          <div className="bg-white/10 p-3 rounded-lg backdrop-blur-sm">
            <div className="text-[11px] opacity-80">Avg Sales Cycle</div>
            <div className="text-lg font-bold">{summary.avgSalesCycleDays || 0}d</div>
          </div>
        </div>
      </div>

      {/* Kanban Board */}
      {loading ? (
        <div className="text-center p-10 text-gray-500">Loading pipeline...</div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
          <div className="flex gap-4 overflow-x-auto pb-6 flex-1 items-start">
            {stages.map((stage: any) => {
              const stageDeals = deals.filter((d) => d.stage === stage.key);
              const stageTotal = stageDeals.reduce((sum, d) => sum + (d.value || 0), 0);

              return (
                <div key={stage.key} className={`flex-shrink-0 w-72 rounded-xl p-3 border ${stage.color || 'bg-gray-50 border-gray-200'} flex flex-col min-h-[500px]`}>
                  <div className="flex justify-between items-center mb-3 pb-2 border-b border-black/10">
                    <div>
                      <h3 className="font-bold text-gray-800 text-sm m-0">{stage.label}</h3>
                      <span className="text-xs text-gray-500">{stageDeals.length} deals • ₹{stageTotal.toLocaleString()}</span>
                    </div>
                  </div>
                  <SortableContext id={stage.key} items={stageDeals.map((d) => d._id)}>
                    <div className="flex-1 min-h-[400px]">
                      {stageDeals.map((deal) => (
                        <SortableDealItem key={deal._id} deal={deal} onClick={() => setSelectedDeal(deal)} />
                      ))}
                    </div>
                  </SortableContext>
                </div>
              );
            })}
          </div>
          <DragOverlay>
            {activeDeal ? (
              <div className="bg-white p-3 rounded-lg shadow-xl border-2 border-brand-primary opacity-90 w-64">
                <div className="font-semibold text-gray-800 text-sm mb-1">{activeDeal.title}</div>
                <div className="text-xs font-bold text-gray-700">₹{(activeDeal.value || 0).toLocaleString()}</div>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {/* Create / Edit Deal Modal */}
      {showDealModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveDeal} className="bg-white rounded-2xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-3 shadow-xl">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-gray-800 m-0">{editingDeal ? 'Edit Opportunity' : 'New Opportunity'}</h2>
              <button type="button" onClick={() => setShowDealModal(false)}><FiX /></button>
            </div>
            <input required placeholder="Deal Title *" value={dealForm.title} onChange={(e) => setDealForm({ ...dealForm, title: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <div className="grid grid-cols-2 gap-3">
              <select value={dealForm.customer} onChange={(e) => setDealForm({ ...dealForm, customer: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="">Select Customer</option>
                {customers.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
              </select>
              <select value={dealForm.assignedTo} onChange={(e) => setDealForm({ ...dealForm, assignedTo: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                <option value="">Assign Owner</option>
                {users.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}
              </select>
              <input type="number" placeholder="Value (₹)" value={dealForm.value} onChange={(e) => setDealForm({ ...dealForm, value: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <input type="number" min={0} max={100} placeholder="Probability %" value={dealForm.probability} onChange={(e) => setDealForm({ ...dealForm, probability: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <select value={dealForm.stage} onChange={(e) => setDealForm({ ...dealForm, stage: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                {stages.map((s: any) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
              <input type="date" value={dealForm.expectedCloseDate} onChange={(e) => setDealForm({ ...dealForm, expectedCloseDate: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <input type="number" min={0} max={100} placeholder="Discount % (>15% needs approval)" value={dealForm.discountPercent} onChange={(e) => setDealForm({ ...dealForm, discountPercent: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              <input type="number" min={0} max={100} placeholder="Commission %" value={dealForm.commissionRate} onChange={(e) => setDealForm({ ...dealForm, commissionRate: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
            </div>
            <input placeholder="Primary Competitor (Optional)" value={dealForm.competitorName} onChange={(e) => setDealForm({ ...dealForm, competitorName: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            {dealForm.stage === 'closed_lost' && (
              <div className="grid grid-cols-2 gap-3">
                <select value={dealForm.lostCategory} onChange={(e) => setDealForm({ ...dealForm, lostCategory: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                  <option value="">Lost Category</option>
                  {['price', 'competitor', 'timing', 'no_budget', 'feature_gap', 'other'].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input placeholder="Lost Reason Details" value={dealForm.lostReason} onChange={(e) => setDealForm({ ...dealForm, lostReason: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowDealModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">{editingDeal ? 'Update Deal' : 'Create Deal'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Deal Detail Modal */}
      {selectedDeal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[1500] flex items-center justify-center p-5">
          <div className="bg-white w-full max-w-5xl h-full max-h-[88vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            <div className="p-6 bg-brand-primary text-white flex justify-between items-center">
              <div>
                <h2 className="text-2xl font-black m-0">{selectedDeal.title}</h2>
                <p className="text-xs opacity-80 uppercase font-bold m-0">
                  ₹{(selectedDeal.value || 0).toLocaleString()} • {selectedDeal.stage} ({selectedDeal.probability ?? 10}%)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => { setSelectedDeal(null); openEditDeal(selectedDeal); }} className="px-3 py-1.5 bg-white/15 rounded-lg text-xs font-bold flex items-center gap-1 hover:bg-white/25">
                  <FiEdit2 /> Edit
                </button>
                <button onClick={() => setSelectedDeal(null)} className="p-2 bg-white/10 rounded-full hover:bg-white/20"><FiX /></button>
              </div>
            </div>

            {selectedDeal.approvalStatus === 'pending' && (
              <div className="px-6 py-3 bg-amber-50 border-b border-amber-200 flex items-center justify-between text-xs">
                <span className="font-bold text-amber-800">Manager Approval Required (Discount: {selectedDeal.discountPercent}%)</span>
                <div className="flex gap-2">
                  <button onClick={() => handleApproveDeal(selectedDeal._id, 'approved')} className="px-3 py-1 bg-emerald-600 text-white rounded font-bold inline-flex items-center gap-1"><FiCheck /> Approve</button>
                  <button onClick={() => handleApproveDeal(selectedDeal._id, 'rejected')} className="px-3 py-1 bg-red-600 text-white rounded font-bold">Reject</button>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-1 space-y-4 text-xs">
                <div className="bg-gray-50 p-4 rounded-xl space-y-2">
                  <div><b>Customer:</b> {selectedDeal.customer?.name || 'N/A'}</div>
                  <div><b>Owner:</b> {selectedDeal.assignedTo?.name || 'Unassigned'}</div>
                  <div><b>Discount:</b> {selectedDeal.discountPercent || 0}% ({selectedDeal.approvalStatus || 'not_required'})</div>
                  <div><b>Commission:</b> {selectedDeal.commissionRate || 0}% (₹{(selectedDeal.commissionAmount || 0).toLocaleString()})</div>
                  {selectedDeal.competitors?.[0]?.name && <div><b>Competitor:</b> {selectedDeal.competitors[0].name}</div>}
                </div>

                <form onSubmit={handleLogDealActivity} className="space-y-2 border border-gray-100 p-3 rounded-xl">
                  <div className="font-bold uppercase text-gray-500">Log Deal Activity</div>
                  <select value={dealActivityType} onChange={(e) => setDealActivityType(e.target.value)} className="w-full p-2 border border-gray-200 rounded text-xs">
                    <option value="call">Call</option>
                    <option value="meeting">Meeting</option>
                    <option value="email">Email</option>
                    <option value="note">Demo / Follow-up Note</option>
                  </select>
                  <input required value={dealActivityNote} onChange={(e) => setDealActivityNote(e.target.value)} placeholder="Activity summary..." className="w-full p-2 border border-gray-200 rounded text-xs" />
                  <button type="submit" className="w-full py-2 bg-brand-primary text-white rounded font-bold">Log Activity</button>
                </form>

                <div>
                  <div className="font-bold uppercase text-gray-400 mb-1.5">Stage History</div>
                  <div className="space-y-1">
                    {(selectedDeal.stageHistory || []).map((h: any, i: number) => (
                      <div key={i} className="p-2 bg-gray-50 rounded flex justify-between">
                        <span>{h.from || 'new'} → <b>{h.to}</b></span>
                        <span className="text-gray-400">{new Date(h.changedAt).toLocaleDateString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-2">
                <DocumentManager relatedTo="Deal" relatedId={selectedDeal._id} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New Pipeline Modal */}
      {showPipelineModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreatePipeline} className="bg-white rounded-2xl p-6 w-full max-w-sm space-y-3 shadow-xl">
            <h3 className="text-lg font-bold m-0">Create Sales Pipeline</h3>
            <input required placeholder="Pipeline Name (e.g. Enterprise Sales)" value={newPipelineName} onChange={(e) => setNewPipelineName(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowPipelineModal(false)} className="px-4 py-2 text-sm text-gray-600">Cancel</button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Create</button>
            </div>
          </form>
        </div>
      )}

      {/* Sales Targets & Commission Modal */}
      {showTargetsModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-xl max-h-[85vh] overflow-y-auto space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold m-0 flex items-center gap-2"><FiAward className="text-brand-primary" /> Sales Targets & Commission</h3>
              <button onClick={() => setShowTargetsModal(false)}><FiX /></button>
            </div>
            <form onSubmit={handleCreateTarget} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input required placeholder="Target Name" value={targetForm.name} onChange={(e) => setTargetForm({ ...targetForm, name: e.target.value })} className="p-2 border border-gray-200 rounded text-xs sm:col-span-2" />
              <input required type="number" placeholder="Goal (₹)" value={targetForm.targetAmount} onChange={(e) => setTargetForm({ ...targetForm, targetAmount: e.target.value })} className="p-2 border border-gray-200 rounded text-xs" />
              <input type="number" placeholder="Comm %" value={targetForm.commissionRate} onChange={(e) => setTargetForm({ ...targetForm, commissionRate: e.target.value })} className="p-2 border border-gray-200 rounded text-xs" />
              <button type="submit" className="sm:col-span-4 py-2 bg-brand-primary text-white rounded text-xs font-bold">Add Target</button>
            </form>
            <div className="space-y-2 text-xs">
              {targets.length === 0 ? (
                <p className="text-gray-400">No targets configured yet.</p>
              ) : targets.map((t) => (
                <div key={t._id} className="p-3 border border-gray-100 rounded-xl space-y-1">
                  <div className="flex justify-between font-bold">
                    <span>{t.name} ({t.period})</span>
                    <span>{t.attainmentPercent}% • Comm: ₹{(t.commissionEarned || 0).toLocaleString()}</span>
                  </div>
                  <div className="text-gray-500">Achieved: ₹{(t.achievedAmount || 0).toLocaleString()} / ₹{(t.targetAmount || 0).toLocaleString()}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
