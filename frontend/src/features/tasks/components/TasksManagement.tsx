'use client';

import React, { useState, useEffect } from 'react';
import {
    FiCheckCircle, FiCalendar, FiList, FiPlus, FiTrash2,
    FiEdit2, FiAlertTriangle, FiBarChart2, FiMessageSquare, FiDownload, FiX
} from 'react-icons/fi';
import apiClient, { downloadAuthenticatedFile } from '@/core/api/client';

const EMPTY_FORM = {
    title: '',
    description: '',
    type: 'follow_up',
    priority: 'medium',
    dueDate: '',
    dueTime: '',
    assignedTo: '',
    relatedModel: '',
    relatedId: '',
    meetingLink: '',
    callDurationSeconds: '',
    recurEnabled: false,
    recurFrequency: 'weekly',
};

export default function TasksManagement() {
    const [view, setView] = useState<'list' | 'calendar' | 'agenda' | 'reports'>('list');
    const [scope, setScope] = useState<'team' | 'mine'>('team');
    const [tasks, setTasks] = useState<any[]>([]);
    const [todayTasks, setTodayTasks] = useState<any[]>([]);
    const [overdueTasks, setOverdueTasks] = useState<any[]>([]);
    const [report, setReport] = useState<any>(null);
    const [users, setUsers] = useState<any[]>([]);
    const [leads, setLeads] = useState<any[]>([]);
    const [customers, setCustomers] = useState<any[]>([]);
    const [deals, setDeals] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    const [showModal, setShowModal] = useState(false);
    const [editing, setEditing] = useState<any>(null);
    const [form, setForm] = useState({ ...EMPTY_FORM });
    const [detailTask, setDetailTask] = useState<any>(null);
    const [commentText, setCommentText] = useState('');
    const [bannerMsg, setBannerMsg] = useState('');

    const fetchAll = async () => {
        setLoading(true);
        try {
            const [tRes, todayRes, overRes, repRes] = await Promise.all([
                apiClient.get(`/tasks?scope=${scope}`),
                apiClient.get('/tasks/today'),
                apiClient.get('/tasks/overdue'),
                apiClient.get('/tasks/reports/summary').catch(() => ({ data: null })),
            ]);
            setTasks(Array.isArray(tRes.data) ? tRes.data : []);
            setTodayTasks(Array.isArray(todayRes.data) ? todayRes.data : []);
            setOverdueTasks(Array.isArray(overRes.data) ? overRes.data : []);
            setReport(repRes.data);
        } catch (err) {
            console.error('Failed to fetch tasks', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchAll();
    }, [scope]);

    useEffect(() => {
        Promise.all([
            apiClient.get('/auth/users').catch(() => ({ data: [] })),
            apiClient.get('/leads').catch(() => ({ data: [] })),
            apiClient.get('/customers').catch(() => ({ data: [] })),
            apiClient.get('/deals').catch(() => ({ data: [] })),
        ]).then(([u, l, c, d]) => {
            setUsers(Array.isArray(u.data) ? u.data : []);
            setLeads(Array.isArray(l.data) ? l.data : l.data?.data || []);
            setCustomers(Array.isArray(c.data) ? c.data : []);
            setDeals(Array.isArray(d.data) ? d.data : d.data?.data || []);
        });
    }, []);

    const openCreate = () => {
        setEditing(null);
        setForm({ ...EMPTY_FORM });
        setShowModal(true);
    };

    const openEdit = (t: any) => {
        setEditing(t);
        setForm({
            title: t.title || '',
            description: t.description || '',
            type: t.type || 'follow_up',
            priority: t.priority || 'medium',
            dueDate: t.dueDate ? String(t.dueDate).slice(0, 10) : '',
            dueTime: t.dueTime || '',
            assignedTo: t.assignedTo?._id || t.assignedTo || '',
            relatedModel: t.relatedTo?.model || '',
            relatedId: t.relatedTo?.id || '',
            meetingLink: t.meetingLink || '',
            callDurationSeconds: t.callDurationSeconds ? String(t.callDurationSeconds) : '',
            recurEnabled: Boolean(t.recurrence?.enabled),
            recurFrequency: t.recurrence?.frequency || 'weekly',
        });
        setShowModal(true);
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        const payload: any = {
            title: form.title,
            description: form.description,
            type: form.type,
            priority: form.priority,
            dueDate: form.dueDate || undefined,
            dueTime: form.dueTime,
            assignedTo: form.assignedTo || undefined,
            meetingLink: form.meetingLink,
            callDurationSeconds: Number(form.callDurationSeconds) || 0,
            recurrence: {
                enabled: form.recurEnabled,
                frequency: form.recurFrequency,
                interval: 1,
            },
        };
        if (form.relatedModel && form.relatedId) {
            payload.relatedTo = { model: form.relatedModel, id: form.relatedId };
        }
        try {
            if (editing) await apiClient.put(`/tasks/${editing._id}`, payload);
            else await apiClient.post('/tasks', payload);
            setShowModal(false);
            fetchAll();
        } catch (err) {
            console.error('Failed to save task', err);
        }
    };

    const completeTask = async (id: string) => {
        try {
            const res = await apiClient.put(`/tasks/${id}/complete`);
            if (res.data?.nextRecurringTask) {
                setBannerMsg('Task completed and next recurring instance created!');
            }
            fetchAll();
        } catch (err: any) {
            alert(err.response?.data?.msg || 'Failed to complete task');
        }
    };

    const deleteTask = async (id: string) => {
        if (!confirm('Delete this task?')) return;
        try {
            await apiClient.delete(`/tasks/${id}`);
            fetchAll();
        } catch (err) {
            console.error('Failed to delete task', err);
        }
    };

    const escalateOverdue = async () => {
        try {
            const res = await apiClient.post('/tasks/escalate-overdue');
            setBannerMsg(`Escalated ${res.data.escalatedCount} overdue task(s) to Urgent.`);
            fetchAll();
        } catch (err) {
            console.error('Failed to escalate', err);
        }
    };

    const addComment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!detailTask || !commentText.trim()) return;
        try {
            const res = await apiClient.post(`/tasks/${detailTask._id}/comments`, { text: commentText.trim() });
            setDetailTask(res.data);
            setCommentText('');
            fetchAll();
        } catch (err) {
            console.error('Failed to add comment', err);
        }
    };

    const googleCalendarUrl = (t: any) => {
        if (!t.dueDate) return '#';
        const dt = new Date(t.dueDate).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
        return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(t.title)}&dates=${dt}/${dt}&details=${encodeURIComponent(t.description || '')}`;
    };

    const relatedOptions = form.relatedModel === 'Lead' ? leads : form.relatedModel === 'Customer' ? customers : form.relatedModel === 'Deal' ? deals : [];

    // Group tasks by date string for Calendar View
    const tasksByDate = tasks.reduce((acc: Record<string, any[]>, t) => {
        const key = t.dueDate ? new Date(t.dueDate).toLocaleDateString() : 'Unscheduled';
        acc[key] = acc[key] || [];
        acc[key].push(t);
        return acc;
    }, {});

    return (
        <div className="p-7.5 max-w-[1300px] mx-auto min-h-[90vh]">
            <div className="bg-gradient-to-r from-brand-primary to-brand-primary-dark text-white p-6.25 rounded-[15px] shadow-lg mb-6 flex flex-wrap justify-between items-center gap-4">
                <div>
                    <h1 className="m-0 mb-2 text-[30px] font-bold">Tasks, Calendar & Productivity</h1>
                    <p className="m-0 opacity-90 text-sm">Manage calls, meetings, recurring follow-ups, team workload, and escalations</p>
                </div>
                <div className="flex flex-wrap gap-2 items-center">
                    <select value={scope} onChange={(e) => setScope(e.target.value as any)} className="bg-white/15 text-white text-xs font-bold px-3 py-2 rounded-lg outline-none">
                        <option value="team" className="text-gray-800">Team Calendar</option>
                        <option value="mine" className="text-gray-800">My Tasks</option>
                    </select>
                    <div className="bg-white/20 p-1 rounded-lg flex text-xs">
                        {[
                            { id: 'list', label: 'List', icon: <FiList className="inline mr-1" /> },
                            { id: 'calendar', label: 'Calendar', icon: <FiCalendar className="inline mr-1" /> },
                            { id: 'agenda', label: 'Agenda', icon: <FiAlertTriangle className="inline mr-1" /> },
                            { id: 'reports', label: 'Workload', icon: <FiBarChart2 className="inline mr-1" /> },
                        ].map((tab) => (
                            <button
                                key={tab.id}
                                className={`px-3 py-1.5 rounded-md font-semibold transition ${view === tab.id ? 'bg-white text-brand-primary' : 'text-white'}`}
                                onClick={() => setView(tab.id as any)}
                            >
                                {tab.icon} {tab.label}
                            </button>
                        ))}
                    </div>
                    <button onClick={() => downloadAuthenticatedFile('/tasks/calendar.ics', 'prodify-calendar.ics')} className="bg-white/15 text-white px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1 hover:bg-white/25">
                        <FiDownload /> .ICS
                    </button>
                    <button onClick={openCreate} className="bg-white text-brand-primary px-4 py-2 rounded-lg font-bold text-sm flex items-center gap-1.5 hover:bg-gray-100">
                        <FiPlus /> Add Task
                    </button>
                </div>
            </div>

            {bannerMsg && (
                <div className="mb-4 px-4 py-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-sm flex justify-between items-center">
                    <span>{bannerMsg}</span>
                    <button onClick={() => setBannerMsg('')}><FiX /></button>
                </div>
            )}

            {loading ? (
                <div className="text-center p-10 text-gray-400">Loading tasks...</div>
            ) : view === 'list' ? (
                <div className="bg-white rounded-[15px] shadow-md border border-gray-200 overflow-x-auto">
                    <table className="w-full text-sm text-left">
                        <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 text-xs uppercase">
                            <tr>
                                <th className="p-4 w-10"></th>
                                <th className="p-4">Task</th>
                                <th className="p-4">Type</th>
                                <th className="p-4">Priority</th>
                                <th className="p-4">Due Date</th>
                                <th className="p-4">Assigned To</th>
                                <th className="p-4 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {tasks.length === 0 ? (
                                <tr><td colSpan={7} className="p-6 text-center text-gray-400">No tasks found.</td></tr>
                            ) : tasks.map((task) => (
                                <tr key={task._id} className="border-b border-gray-50 hover:bg-gray-50/50">
                                    <td className="p-4 text-center">
                                        <button onClick={() => completeTask(task._id)} className={`text-xl ${task.status === 'completed' ? 'text-green-500' : 'text-gray-300 hover:text-brand-primary'}`}>
                                            <FiCheckCircle />
                                        </button>
                                    </td>
                                    <td className="p-4">
                                        <div className={`font-semibold ${task.status === 'completed' ? 'line-through text-gray-400' : 'text-gray-800'}`}>
                                            {task.title}
                                            {task.recurrence?.enabled && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">↻ {task.recurrence.frequency}</span>}
                                        </div>
                                        {task.relatedTo?.model && <div className="text-xs text-gray-400">Linked: {task.relatedTo.model}</div>}
                                    </td>
                                    <td className="p-4 capitalize text-xs">{task.type}</td>
                                    <td className="p-4">
                                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${task.priority === 'urgent' ? 'bg-red-100 text-red-700' : task.priority === 'high' ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-600'}`}>
                                            {task.priority}
                                        </span>
                                    </td>
                                    <td className="p-4 text-xs text-gray-600">{task.dueDate ? new Date(task.dueDate).toLocaleDateString() : '—'}</td>
                                    <td className="p-4 text-xs text-gray-600">{task.assignedTo?.name || 'Unassigned'}</td>
                                    <td className="p-4 text-right space-x-1.5 whitespace-nowrap">
                                        {task.dueDate && (
                                            <a href={googleCalendarUrl(task)} target="_blank" rel="noreferrer" className="text-[11px] px-2 py-1 border border-gray-200 rounded hover:bg-gray-50 text-gray-600">
                                                +GCal
                                            </a>
                                        )}
                                        <button onClick={() => setDetailTask(task)} className="p-1.5 text-gray-500 hover:text-blue-600" title="Comments"><FiMessageSquare /></button>
                                        <button onClick={() => openEdit(task)} className="p-1.5 text-gray-500 hover:text-brand-primary" title="Edit"><FiEdit2 /></button>
                                        <button onClick={() => deleteTask(task._id)} className="p-1.5 text-gray-400 hover:text-red-500" title="Delete"><FiTrash2 /></button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : view === 'calendar' ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {Object.entries(tasksByDate).map(([dateLabel, items]) => (
                        <div key={dateLabel} className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm space-y-2">
                            <div className="font-bold text-sm text-brand-primary border-b border-gray-100 pb-2">{dateLabel}</div>
                            {items.map((t) => (
                                <div key={t._id} className="p-2.5 bg-gray-50 rounded-xl text-xs flex justify-between items-center gap-2">
                                    <div>
                                        <div className="font-semibold text-gray-800">{t.title}</div>
                                        <div className="text-gray-400 uppercase">{t.type} • {t.assignedTo?.name || 'Unassigned'}</div>
                                    </div>
                                    <span className="px-2 py-0.5 rounded bg-white border border-gray-200 font-bold">{t.status}</span>
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
            ) : view === 'agenda' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-3">
                        <h3 className="font-bold text-gray-800 m-0">Today&apos;s Agenda ({todayTasks.length})</h3>
                        {todayTasks.length === 0 ? <p className="text-xs text-gray-400">No tasks due today.</p> : todayTasks.map((t) => (
                            <div key={t._id} className="p-3 bg-gray-50 rounded-xl flex justify-between items-center text-xs">
                                <span className="font-semibold">{t.title}</span>
                                <span className="uppercase font-bold text-brand-primary">{t.type}</span>
                            </div>
                        ))}
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-red-200 shadow-sm space-y-3">
                        <div className="flex justify-between items-center">
                            <h3 className="font-bold text-red-700 m-0">Overdue ({overdueTasks.length})</h3>
                            <button onClick={escalateOverdue} className="px-3 py-1.5 bg-red-600 text-white rounded-lg text-xs font-bold">
                                Escalate Overdue
                            </button>
                        </div>
                        {overdueTasks.length === 0 ? <p className="text-xs text-gray-400">No overdue tasks.</p> : overdueTasks.map((t) => (
                            <div key={t._id} className="p-3 bg-red-50 rounded-xl flex justify-between items-center text-xs">
                                <span className="font-semibold text-red-900">{t.title}</span>
                                <span className="text-red-700 font-bold">{new Date(t.dueDate).toLocaleDateString()}</span>
                            </div>
                        ))}
                    </div>
                </div>
            ) : (
                <div className="space-y-4">
                    {report && (
                        <>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                <div className="bg-white p-4 rounded-xl border border-gray-200"><div className="text-xs text-gray-400">Total Tasks</div><div className="text-2xl font-black">{report.total}</div></div>
                                <div className="bg-white p-4 rounded-xl border border-gray-200"><div className="text-xs text-gray-400">Completed</div><div className="text-2xl font-black text-emerald-600">{report.completed}</div></div>
                                <div className="bg-white p-4 rounded-xl border border-gray-200"><div className="text-xs text-gray-400">Overdue</div><div className="text-2xl font-black text-red-600">{report.overdue}</div></div>
                                <div className="bg-white p-4 rounded-xl border border-gray-200"><div className="text-xs text-gray-400">Completion Rate</div><div className="text-2xl font-black text-brand-primary">{report.completionRate}%</div></div>
                            </div>
                            <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-gray-50 text-gray-500 uppercase">
                                        <tr><th className="p-3">Team Member</th><th className="p-3">Total</th><th className="p-3">Pending</th><th className="p-3">Completed</th><th className="p-3">Overdue</th></tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {(report.workload || []).map((w: any) => (
                                            <tr key={w.userId}>
                                                <td className="p-3 font-bold text-gray-800">{w.name}</td>
                                                <td className="p-3">{w.total}</td>
                                                <td className="p-3">{w.pending}</td>
                                                <td className="p-3 text-emerald-600 font-bold">{w.completed}</td>
                                                <td className="p-3 text-red-600 font-bold">{w.overdue}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* Add / Edit Task Modal */}
            {showModal && (
                <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleSave} className="bg-white rounded-2xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto space-y-3 shadow-xl">
                        <div className="flex justify-between items-center">
                            <h2 className="text-lg font-bold m-0">{editing ? 'Edit Task / Activity' : 'New Task / Meeting / Call'}</h2>
                            <button type="button" onClick={() => setShowModal(false)}><FiX /></button>
                        </div>
                        <input required placeholder="Title *" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        <div className="grid grid-cols-2 gap-3">
                            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="follow_up">Follow-up</option>
                                <option value="call">Call Log</option>
                                <option value="meeting">Meeting</option>
                                <option value="demo">Demo</option>
                                <option value="email">Email</option>
                                <option value="other">Other</option>
                            </select>
                            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="low">Priority: Low</option>
                                <option value="medium">Priority: Medium</option>
                                <option value="high">Priority: High</option>
                                <option value="urgent">Priority: Urgent</option>
                            </select>
                            <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm" />
                            <select value={form.assignedTo} onChange={(e) => setForm({ ...form, assignedTo: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="">Assign To (Me)</option>
                                {users.map((u) => <option key={u._id} value={u._id}>{u.name}</option>)}
                            </select>
                            <select value={form.relatedModel} onChange={(e) => setForm({ ...form, relatedModel: e.target.value, relatedId: '' })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                <option value="">Link to Record (Optional)</option>
                                <option value="Lead">Lead</option>
                                <option value="Customer">Customer</option>
                                <option value="Deal">Deal</option>
                            </select>
                            {form.relatedModel && (
                                <select value={form.relatedId} onChange={(e) => setForm({ ...form, relatedId: e.target.value })} className="p-2.5 border border-gray-200 rounded-lg text-sm">
                                    <option value="">Select {form.relatedModel}</option>
                                    {relatedOptions.map((item: any) => <option key={item._id} value={item._id}>{item.name || item.title}</option>)}
                                </select>
                            )}
                        </div>
                        {form.type === 'meeting' && (
                            <input placeholder="Google Meet / Zoom Link" value={form.meetingLink} onChange={(e) => setForm({ ...form, meetingLink: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        )}
                        {form.type === 'call' && (
                            <input type="number" placeholder="Call Duration (seconds)" value={form.callDurationSeconds} onChange={(e) => setForm({ ...form, callDurationSeconds: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        )}
                        <div className="flex items-center gap-3 text-xs">
                            <label className="inline-flex items-center gap-1.5 font-semibold">
                                <input type="checkbox" checked={form.recurEnabled} onChange={(e) => setForm({ ...form, recurEnabled: e.target.checked })} />
                                Recurring Task
                            </label>
                            {form.recurEnabled && (
                                <select value={form.recurFrequency} onChange={(e) => setForm({ ...form, recurFrequency: e.target.value })} className="p-1.5 border border-gray-200 rounded">
                                    <option value="daily">Daily</option>
                                    <option value="weekly">Weekly</option>
                                    <option value="monthly">Monthly</option>
                                </select>
                            )}
                        </div>
                        <textarea placeholder="Description..." value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm h-20" />
                        <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-sm text-gray-600">Cancel</button>
                            <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">{editing ? 'Update' : 'Create'}</button>
                        </div>
                    </form>
                </div>
            )}

            {/* Task Comments Modal */}
            {detailTask && (
                <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl p-6 w-full max-w-md space-y-4 shadow-xl">
                        <div className="flex justify-between items-center">
                            <h3 className="text-lg font-bold m-0">{detailTask.title}</h3>
                            <button onClick={() => setDetailTask(null)}><FiX /></button>
                        </div>
                        <div className="space-y-2 max-h-60 overflow-y-auto text-xs">
                            {(detailTask.comments || []).length === 0 ? (
                                <p className="text-gray-400">No comments yet.</p>
                            ) : detailTask.comments.map((c: any, idx: number) => (
                                <div key={idx} className="p-2.5 bg-gray-50 rounded-lg">
                                    <div className="font-bold text-gray-700">{c.user?.name || 'User'}</div>
                                    <div>{c.text}</div>
                                </div>
                            ))}
                        </div>
                        <form onSubmit={addComment} className="flex gap-2">
                            <input required value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="Write a comment..." className="flex-1 p-2 border border-gray-200 rounded-lg text-xs" />
                            <button type="submit" className="px-3 py-2 bg-brand-primary text-white rounded-lg text-xs font-bold">Post</button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
