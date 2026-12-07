'use client';

import React, { useEffect, useState, useCallback } from 'react';
import RevenueChart from '@/shared/components/charts/RevenueChart';
import OrderStatusChart from '@/shared/components/charts/OrderStatusChart';
import SalesByCategoryChart from '@/shared/components/charts/SalesByCategoryChart';
import CustomerChart from '@/shared/components/charts/CustomerChart';
import apiClient from '@/core/api/client';
import { FiTrendingUp, FiShoppingBag, FiUsers, FiDollarSign } from 'react-icons/fi';

const AnalyticsDashboard = () => {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [overview, setOverview] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
      const res = await apiClient.get('/analytics/overview', { params });
      setOverview(res.data);
    } catch (err) {
      console.error('Failed to load analytics overview', err);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const kpis = overview?.kpis || {};
  const growthPct =
    kpis.previousRevenue > 0
      ? Math.round(((kpis.currentRevenue - kpis.previousRevenue) / kpis.previousRevenue) * 100)
      : kpis.currentRevenue > 0
      ? 100
      : 0;

  const revenueData = {
    labels: [
      ...(overview?.monthlyRevenue?.map((m: any) => m._id) || []),
      ...(overview?.forecast?.map((f: any) => `${f.month} (Fcst)`) || []),
    ],
    datasets: [
      {
        label: 'Actual Revenue',
        data: [
          ...(overview?.monthlyRevenue?.map((m: any) => m.total) || []),
          ...(overview?.forecast?.map(() => null) || []),
        ],
        borderColor: '#0d6dfd',
        backgroundColor: 'rgba(13, 109, 253, 0.1)',
        fill: true,
        tension: 0.3,
      },
      {
        label: 'Projected Forecast',
        data: [
          ...(overview?.monthlyRevenue?.map(() => null) || []),
          ...(overview?.forecast?.map((f: any) => f.projected) || []),
        ],
        borderColor: 'var(--brand-primary)',
        backgroundColor: 'rgba(16, 185, 129, 0.1)',
        borderDash: [5, 5],
        fill: true,
        tension: 0.3,
      },
    ],
  };

  const orderStatusData = {
    labels: overview?.orderStatus?.map((s: any) => s._id || 'unknown') || ['No Data'],
    datasets: [
      {
        data: overview?.orderStatus?.map((s: any) => s.count) || [1],
        backgroundColor: ['#10b981', '#f59e0b', '#3b82f6', '#ef4444', '#64748b'],
        borderWidth: 0,
      },
    ],
  };

  const salesByCategoryData = {
    labels: overview?.categorySales?.map((c: any) => c._id) || ['No Data'],
    datasets: [
      {
        label: 'Sales (INR)',
        data: overview?.categorySales?.map((c: any) => c.total) || [0],
        backgroundColor: ['var(--brand-primary)', '#0d6dfd', '#f59e0b', '#ef4444', '#64748b'],
      },
    ],
  };

  const customerData = {
    labels: overview?.customerGrowth?.map((c: any) => c._id) || ['No Data'],
    datasets: [
      {
        label: 'New Customers',
        data: overview?.customerGrowth?.map((c: any) => c.count) || [0],
        borderColor: 'var(--brand-primary)',
        backgroundColor: 'transparent',
        borderWidth: 3,
        tension: 0.3,
      },
    ],
  };

  return (
    <div className="p-6 max-w-[1440px] mx-auto space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 m-0">Tenant Analytics & Forecasting</h1>
          <p className="text-sm text-gray-500 mt-1 mb-0">Live period comparison, revenue forecasting, and category intelligence</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-3 py-2 border border-gray-200 rounded-xl text-xs bg-white" />
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-3 py-2 border border-gray-200 rounded-xl text-xs bg-white" />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
          <div className="text-xs text-gray-500 flex items-center gap-1"><FiDollarSign /> Period Revenue</div>
          <div className="text-2xl font-bold text-gray-800 mt-1">₹{Number(kpis.currentRevenue || 0).toLocaleString()}</div>
          <div className="text-xs text-emerald-600 mt-1">Prev: ₹{Number(kpis.previousRevenue || 0).toLocaleString()} ({growthPct}%)</div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
          <div className="text-xs text-gray-500 flex items-center gap-1"><FiShoppingBag /> Period Orders</div>
          <div className="text-2xl font-bold text-blue-600 mt-1">{kpis.orderCount || 0}</div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
          <div className="text-xs text-gray-500 flex items-center gap-1"><FiUsers /> Total Customers</div>
          <div className="text-2xl font-bold text-indigo-600 mt-1">{kpis.totalCustomers || 0}</div>
          <div className="text-xs text-gray-500 mt-1">Active: {kpis.activeCustomers || 0}</div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
          <div className="text-xs text-gray-500 flex items-center gap-1"><FiTrendingUp /> New Customers</div>
          <div className="text-2xl font-bold text-emerald-600 mt-1">{kpis.newCustomers || 0}</div>
        </div>
      </div>

      {loading ? (
        <div className="p-10 text-center text-gray-400">Loading charts...</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm h-[380px]">
            <RevenueChart data={revenueData} title="Revenue vs Forecast" />
          </div>
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm h-[380px]">
            <OrderStatusChart data={orderStatusData} />
          </div>
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm h-[380px]">
            <SalesByCategoryChart data={salesByCategoryData} />
          </div>
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm h-[380px]">
            <CustomerChart data={customerData} />
          </div>
        </div>
      )}
    </div>
  );
};

export default AnalyticsDashboard;
