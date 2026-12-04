'use client';

import React, { useEffect, useState } from 'react';
import apiClient from '@/core/api/client';
import { FiBookOpen, FiPlus, FiSearch, FiTrash2 } from 'react-icons/fi';

export default function KnowledgeBase() {
    const [articles, setArticles] = useState<any[]>([]);
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);
    const [showModal, setShowModal] = useState(false);
    const [form, setForm] = useState({ title: '', category: 'Getting Started', content: '' });

    const fetchArticles = async () => {
        setLoading(true);
        try {
            const res = await apiClient.get('/kb');
            setArticles(Array.isArray(res.data) ? res.data : []);
        } catch {
            try {
                const pub = await apiClient.get('/kb/public');
                setArticles(Array.isArray(pub.data) ? pub.data : []);
            } catch {
                setArticles([]);
            }
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchArticles();
    }, []);

    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            await apiClient.post('/kb', form);
            setForm({ title: '', category: 'Getting Started', content: '' });
            setShowModal(false);
            fetchArticles();
        } catch (err) {
            console.error('Failed to publish article', err);
        }
    };

    const handleDelete = async (id: string) => {
        try {
            await apiClient.delete(`/kb/${id}`);
            fetchArticles();
        } catch (err) {
            console.error('Failed to delete article', err);
        }
    };

    const filtered = articles.filter((a) =>
        a.title?.toLowerCase().includes(search.toLowerCase()) ||
        a.category?.toLowerCase().includes(search.toLowerCase()) ||
        a.content?.toLowerCase().includes(search.toLowerCase())
    );

    return (
        <div className="p-7.5 max-w-[1100px] mx-auto min-h-[85vh]">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800 m-0 flex items-center gap-2">
                        <FiBookOpen className="text-brand-primary" /> Knowledge Base & Help Center
                    </h1>
                    <p className="text-sm text-gray-500 mt-1">FAQs, onboarding guides, and troubleshooting articles</p>
                </div>
                <button
                    onClick={() => setShowModal(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold shadow hover:opacity-90"
                >
                    <FiPlus /> New Article
                </button>
            </div>

            <div className="relative max-w-md mb-6">
                <FiSearch className="absolute left-3.5 top-3 text-gray-400" />
                <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search help articles..."
                    className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm outline-none focus:border-brand-primary"
                />
            </div>

            {loading ? (
                <div className="p-10 text-center text-gray-400 text-sm">Loading articles...</div>
            ) : filtered.length === 0 ? (
                <div className="p-10 bg-white rounded-2xl border border-gray-100 text-center text-gray-400 text-sm">
                    No articles published yet.
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filtered.map((art) => (
                        <div key={art._id} className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm space-y-2">
                            <div className="flex items-start justify-between gap-2">
                                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-brand-primary/10 text-brand-primary">
                                    {art.category}
                                </span>
                                <button onClick={() => handleDelete(art._id)} className="text-gray-400 hover:text-red-500 p-1">
                                    <FiTrash2 size={14} />
                                </button>
                            </div>
                            <h3 className="font-bold text-gray-800 text-base m-0">{art.title}</h3>
                            <p className="text-sm text-gray-600 whitespace-pre-line line-clamp-4">{art.content}</p>
                        </div>
                    ))}
                </div>
            )}

            {showModal && (
                <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleCreate} className="bg-white rounded-2xl p-6 w-full max-w-md space-y-3 shadow-xl">
                        <h2 className="text-lg font-bold text-gray-800 m-0">Publish Knowledge Base Article</h2>
                        <input required placeholder="Article Title *" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        <input placeholder="Category (e.g. Billing, Onboarding)" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
                        <textarea required placeholder="Article Content *" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm h-32" />
                        <div className="flex justify-end gap-2 pt-2">
                            <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">Cancel</button>
                            <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">Publish</button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
