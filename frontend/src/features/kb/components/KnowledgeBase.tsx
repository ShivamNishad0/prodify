'use client';

import React, { useEffect, useState, useCallback } from 'react';
import apiClient from '@/core/api/client';
import {
  FiBookOpen,
  FiPlus,
  FiSearch,
  FiTrash2,
  FiEdit2,
  FiThumbsUp,
  FiThumbsDown,
  FiEye,
  FiClock,
  FiLock,
  FiGlobe,
  FiBarChart2,
  FiRotateCcw,
} from 'react-icons/fi';

export default function KnowledgeBase() {
  const [activeTab, setActiveTab] = useState<'articles' | 'analytics'>('articles');
  const [articles, setArticles] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any | null>(null);
  const [search, setSearch] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'public' | 'internal'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  const [showModal, setShowModal] = useState(false);
  const [editingArticle, setEditingArticle] = useState<any | null>(null);
  const [form, setForm] = useState({
    title: '',
    category: 'Getting Started',
    tags: '',
    visibility: 'public',
    isPublished: true,
    content: '',
    changeNote: '',
  });

  const [selectedArticle, setSelectedArticle] = useState<any | null>(null);
  const [relatedArticles, setRelatedArticles] = useState<any[]>([]);
  const [feedbackSent, setFeedbackSent] = useState(false);

  const fetchArticles = useCallback(async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (visibilityFilter !== 'all') params.visibility = visibilityFilter;
      if (categoryFilter !== 'all') params.category = categoryFilter;
      if (search.trim()) params.search = search.trim();
      const res = await apiClient.get('/kb', { params });
      setArticles(Array.isArray(res.data) ? res.data : []);
    } catch {
      try {
        const pub = await apiClient.get('/kb/public', { params: { search: search.trim() || undefined } });
        setArticles(Array.isArray(pub.data) ? pub.data : []);
      } catch {
        setArticles([]);
      }
    } finally {
      setLoading(false);
    }
  }, [visibilityFilter, categoryFilter, search]);

  const fetchAnalytics = async () => {
    try {
      const res = await apiClient.get('/kb/analytics/summary');
      setAnalytics(res.data);
    } catch {
      setAnalytics(null);
    }
  };

  useEffect(() => {
    if (activeTab === 'articles') fetchArticles();
    if (activeTab === 'analytics') fetchAnalytics();
  }, [activeTab, fetchArticles]);

  const openCreateModal = () => {
    setEditingArticle(null);
    setForm({
      title: '',
      category: 'Getting Started',
      tags: '',
      visibility: 'public',
      isPublished: true,
      content: '',
      changeNote: '',
    });
    setShowModal(true);
  };

  const openEditModal = (art: any) => {
    setEditingArticle(art);
    setForm({
      title: art.title || '',
      category: art.category || 'General',
      tags: Array.isArray(art.tags) ? art.tags.join(', ') : '',
      visibility: art.visibility || 'public',
      isPublished: art.isPublished !== undefined ? art.isPublished : true,
      content: art.content || '',
      changeNote: '',
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        title: form.title,
        category: form.category,
        tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
        visibility: form.visibility,
        isPublished: form.isPublished,
        content: form.content,
        changeNote: form.changeNote,
      };
      if (editingArticle) {
        await apiClient.put(`/kb/${editingArticle._id}`, payload);
      } else {
        await apiClient.post('/kb', payload);
      }
      setShowModal(false);
      fetchArticles();
    } catch (err) {
      console.error('Failed to save article', err);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiClient.delete(`/kb/${id}`);
      if (selectedArticle?._id === id) setSelectedArticle(null);
      fetchArticles();
    } catch (err) {
      console.error('Failed to delete article', err);
    }
  };

  const openArticleReader = async (art: any) => {
    setSelectedArticle(art);
    setFeedbackSent(false);
    try {
      await apiClient.post(`/kb/${art._id}/view`);
      const rel = await apiClient.get(`/kb/${art._id}/related`).catch(() => ({ data: [] }));
      setRelatedArticles(Array.isArray(rel.data) ? rel.data : []);
    } catch {
      setRelatedArticles([]);
    }
  };

  const handleFeedback = async (helpful: boolean) => {
    if (!selectedArticle || feedbackSent) return;
    try {
      const res = await apiClient.post(`/kb/${selectedArticle._id}/feedback`, { helpful });
      setFeedbackSent(true);
      setSelectedArticle({
        ...selectedArticle,
        helpfulCount: res.data.helpfulCount,
        notHelpfulCount: res.data.notHelpfulCount,
      });
      fetchArticles();
    } catch (err) {
      console.error('Failed to submit feedback', err);
    }
  };

  const handleRestoreVersion = async (versionNumber: number) => {
    if (!selectedArticle) return;
    try {
      const res = await apiClient.post(`/kb/${selectedArticle._id}/restore/${versionNumber}`);
      setSelectedArticle(res.data);
      fetchArticles();
    } catch (err) {
      console.error('Failed to restore version', err);
    }
  };

  const categories = ['all', ...Array.from(new Set(articles.map((a) => a.category).filter(Boolean)))];

  return (
    <div className="p-6 max-w-[1200px] mx-auto min-h-[85vh]">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 m-0 flex items-center gap-2">
            <FiBookOpen className="text-brand-primary" /> Knowledge Base & Help Center
          </h1>
          <p className="text-sm text-gray-500 mt-1">Public & internal articles, version history, feedback & analytics</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex bg-white border border-gray-200 rounded-xl p-1">
            <button
              onClick={() => setActiveTab('articles')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${activeTab === 'articles' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}
            >
              Articles
            </button>
            <button
              onClick={() => setActiveTab('analytics')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 ${activeTab === 'analytics' ? 'bg-brand-primary text-white' : 'text-gray-600'}`}
            >
              <FiBarChart2 /> Analytics
            </button>
          </div>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-brand-primary text-white rounded-xl text-sm font-bold shadow hover:opacity-90"
          >
            <FiPlus /> New Article
          </button>
        </div>
      </div>

      {activeTab === 'articles' && (
        <>
          <div className="flex flex-wrap gap-3 mb-6">
            <div className="relative flex-1 min-w-[240px]">
              <FiSearch className="absolute left-3.5 top-3 text-gray-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search articles, tags, content..."
                className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm outline-none focus:border-brand-primary"
              />
            </div>
            <select
              value={visibilityFilter}
              onChange={(e) => setVisibilityFilter(e.target.value as any)}
              className="px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
            >
              <option value="all">All Visibility</option>
              <option value="public">Public Only</option>
              <option value="internal">Internal Only</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>{cat === 'all' ? 'All Categories' : cat}</option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="p-10 text-center text-gray-400 text-sm">Loading articles...</div>
          ) : articles.length === 0 ? (
            <div className="p-10 bg-white rounded-2xl border border-gray-100 text-center text-gray-400 text-sm">
              No matching articles found.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {articles.map((art) => (
                <div
                  key={art._id}
                  className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm space-y-2.5 hover:border-brand-primary/40 transition"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-brand-primary/10 text-brand-primary">
                        {art.category}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 ${
                          art.visibility === 'internal' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {art.visibility === 'internal' ? <FiLock size={10} /> : <FiGlobe size={10} />}
                        {art.visibility || 'public'}
                      </span>
                      <span className="text-[11px] text-gray-400 font-semibold">v{art.version || 1}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => openEditModal(art)} className="text-gray-400 hover:text-brand-primary p-1" title="Edit">
                        <FiEdit2 size={14} />
                      </button>
                      <button onClick={() => handleDelete(art._id)} className="text-gray-400 hover:text-red-500 p-1" title="Delete">
                        <FiTrash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <h3
                    onClick={() => openArticleReader(art)}
                    className="font-bold text-gray-800 text-base m-0 cursor-pointer hover:text-brand-primary"
                  >
                    {art.title}
                  </h3>
                  <p className="text-sm text-gray-600 whitespace-pre-line line-clamp-3 m-0">{art.content}</p>

                  {art.tags?.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {art.tags.map((t: string) => (
                        <span key={t} className="px-2 py-0.5 rounded bg-gray-100 text-gray-600 text-[10px] font-semibold">
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-gray-100 text-xs text-gray-400">
                    <div className="flex items-center gap-3">
                      <span className="flex items-center gap-1"><FiEye /> {art.views || 0}</span>
                      <span className="flex items-center gap-1"><FiThumbsUp /> {art.helpfulCount || 0}</span>
                      <span className="flex items-center gap-1"><FiThumbsDown /> {art.notHelpfulCount || 0}</span>
                    </div>
                    <button
                      onClick={() => openArticleReader(art)}
                      className="text-brand-primary font-bold hover:underline"
                    >
                      Read & History →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {activeTab === 'analytics' && analytics && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">Total Articles</div>
              <div className="text-2xl font-bold text-gray-800 mt-1">{analytics.totalArticles}</div>
              <div className="text-[11px] text-gray-400 mt-1">{analytics.publicCount} public • {analytics.internalCount} internal</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">Total Views</div>
              <div className="text-2xl font-bold text-blue-600 mt-1">{analytics.totalViews}</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">Helpfulness Score</div>
              <div className="text-2xl font-bold text-emerald-600 mt-1">{analytics.helpfulRatio}%</div>
              <div className="text-[11px] text-gray-400 mt-1">{analytics.totalHelpful} helpful / {analytics.totalNotHelpful} not helpful</div>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm">
              <div className="text-xs text-gray-500">Categories</div>
              <div className="text-2xl font-bold text-indigo-600 mt-1">{analytics.byCategory?.length || 0}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
              <h3 className="text-base font-bold text-gray-800 mt-0 mb-3">Top Viewed Articles</h3>
              <div className="space-y-2">
                {analytics.topViewed?.map((a: any) => (
                  <div key={a._id} className="flex justify-between text-sm py-1.5 border-b border-gray-100">
                    <span className="text-gray-700 truncate pr-2">{a.title}</span>
                    <span className="font-bold text-gray-900">{a.views || 0} views</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
              <h3 className="text-base font-bold text-gray-800 mt-0 mb-3">Needs Improvement</h3>
              <div className="space-y-2">
                {analytics.needsImprovement?.length === 0 ? (
                  <p className="text-sm text-gray-400">No negative feedback recorded yet.</p>
                ) : (
                  analytics.needsImprovement?.map((a: any) => (
                    <div key={a._id} className="flex justify-between text-sm py-1.5 border-b border-gray-100">
                      <span className="text-gray-700 truncate pr-2">{a.title}</span>
                      <span className="font-bold text-red-600">{a.notHelpfulCount} unhelpful</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Article Reader + Version History + Related Modal */}
      {selectedArticle && (
        <div className="fixed inset-0 bg-black/45 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-2xl max-h-[88vh] overflow-y-auto shadow-xl space-y-4">
            <div className="flex justify-between items-start gap-3">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-brand-primary/10 text-brand-primary">{selectedArticle.category}</span>
                  <span className="text-xs font-semibold text-gray-500">Version {selectedArticle.version || 1}</span>
                </div>
                <h2 className="text-xl font-bold text-gray-800 m-0">{selectedArticle.title}</h2>
              </div>
              <button onClick={() => setSelectedArticle(null)} className="text-sm text-gray-500 hover:text-gray-800 font-bold">
                Close ✕
              </button>
            </div>

            <div className="text-sm text-gray-700 whitespace-pre-line bg-gray-50 p-4 rounded-xl border border-gray-100">
              {selectedArticle.content}
            </div>

            {/* Helpful / Not Helpful Feedback */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 border border-gray-100">
              <span className="text-xs font-bold text-gray-700">Was this article helpful?</span>
              <div className="flex items-center gap-2">
                <button
                  disabled={feedbackSent}
                  onClick={() => handleFeedback(true)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold flex items-center gap-1 hover:bg-emerald-100 disabled:opacity-50"
                >
                  <FiThumbsUp /> Yes ({selectedArticle.helpfulCount || 0})
                </button>
                <button
                  disabled={feedbackSent}
                  onClick={() => handleFeedback(false)}
                  className="px-3 py-1.5 rounded-lg bg-red-50 text-red-700 text-xs font-bold flex items-center gap-1 hover:bg-red-100 disabled:opacity-50"
                >
                  <FiThumbsDown /> No ({selectedArticle.notHelpfulCount || 0})
                </button>
              </div>
            </div>

            {/* Related Articles */}
            {relatedArticles.length > 0 && (
              <div>
                <h4 className="text-xs font-bold uppercase text-gray-500 mb-2 mt-0">Related Articles</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {relatedArticles.map((rel) => (
                    <button
                      key={rel._id}
                      onClick={() => openArticleReader(rel)}
                      className="text-left p-2.5 rounded-lg border border-gray-200 hover:border-brand-primary text-xs"
                    >
                      <div className="font-bold text-gray-800">{rel.title}</div>
                      <div className="text-gray-500">{rel.category}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Version History */}
            {selectedArticle.versions?.length > 0 && (
              <div>
                <h4 className="text-xs font-bold uppercase text-gray-500 mb-2 mt-0 flex items-center gap-1">
                  <FiClock /> Version History
                </h4>
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {[...selectedArticle.versions].reverse().map((v: any) => (
                    <div key={v.version} className="flex items-center justify-between p-2.5 rounded-lg bg-gray-50 border border-gray-100 text-xs">
                      <div>
                        <span className="font-bold text-gray-800">v{v.version}</span> — {v.changeNote || 'Snapshot'}
                        <div className="text-gray-400">{new Date(v.editedAt).toLocaleString()}</div>
                      </div>
                      <button
                        onClick={() => handleRestoreVersion(v.version)}
                        className="px-2.5 py-1 rounded bg-white border border-gray-200 text-gray-700 font-semibold hover:border-brand-primary flex items-center gap-1"
                      >
                        <FiRotateCcw size={11} /> Restore
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white rounded-2xl p-6 w-full max-w-lg space-y-3 shadow-xl">
            <h2 className="text-lg font-bold text-gray-800 m-0">
              {editingArticle ? `Edit Article (v${editingArticle.version || 1})` : 'Create Knowledge Base Article'}
            </h2>
            <input
              required
              placeholder="Article Title *"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                placeholder="Category (e.g. Billing, Onboarding)"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="p-2.5 border border-gray-200 rounded-lg text-sm"
              />
              <select
                value={form.visibility}
                onChange={(e) => setForm({ ...form, visibility: e.target.value })}
                className="p-2.5 border border-gray-200 rounded-lg text-sm"
              >
                <option value="public">Public (Help Center)</option>
                <option value="internal">Internal (Agents Only)</option>
              </select>
            </div>
            <input
              placeholder="Tags (comma-separated, e.g. billing, invoice, refund)"
              value={form.tags}
              onChange={(e) => setForm({ ...form, tags: e.target.value })}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm"
            />
            <textarea
              required
              placeholder="Article Content *"
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              className="w-full p-2.5 border border-gray-200 rounded-lg text-sm h-36"
            />
            {editingArticle && (
              <input
                placeholder="Version change note (e.g. Updated SLA steps)"
                value={form.changeNote}
                onChange={(e) => setForm({ ...form, changeNote: e.target.value })}
                className="w-full p-2.5 border border-gray-200 rounded-lg text-sm"
              />
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-sm text-gray-600 rounded-lg hover:bg-gray-100">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm font-bold text-white bg-brand-primary rounded-lg">
                {editingArticle ? 'Save New Version' : 'Publish'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
