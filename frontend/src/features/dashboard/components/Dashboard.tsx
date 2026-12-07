'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Footer from '@/shared/components/Footer';
import RevenueChart from '@/shared/components/charts/RevenueChart';
import CustomerChart from '@/shared/components/charts/CustomerChart';
import SalesByCategoryChart from '@/shared/components/charts/SalesByCategoryChart';
import OrderStatusChart from '@/shared/components/charts/OrderStatusChart';
import apiClient from '@/core/api/client';

const ROLE_DASHBOARDS = [
  { key: 'ceo', label: 'CEO' },
  { key: 'sales_manager', label: 'Sales Manager' },
  { key: 'salesperson', label: 'Salesperson' },
  { key: 'support_manager', label: 'Support Manager' },
  { key: 'accountant', label: 'Accountant' },
  { key: 'marketing', label: 'Marketing' },
  { key: 'operations', label: 'Operations' },
];

const Dashboard = () => {
  const [days, setDays] = useState<number>(30);
  const [selectedRole, setSelectedRole] = useState<string>('ceo');
  const [roleKpis, setRoleKpis] = useState<any[]>([]);
  const [overview, setOverview] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const end = new Date();
      const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
      const params = { startDate: start.toISOString(), endDate: end.toISOString() };

      const [roleRes, ovRes] = await Promise.all([
        apiClient.get('/analytics/role-dashboard', { params: { ...params, role: selectedRole } }).catch(() => ({ data: { kpis: [] } })),
        apiClient.get('/analytics/overview', { params }).catch(() => ({ data: null })),
      ]);

      setRoleKpis(Array.isArray(roleRes.data?.kpis) ? roleRes.data.kpis : []);
      setOverview(ovRes.data);
    } finally {
      setLoading(false);
    }
  }, [days, selectedRole]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const revenueLabels = [
    ...(overview?.monthlyRevenue?.map((m: any) => m._id) || []),
    ...(overview?.forecast?.map((f: any) => `${f.month} (Fcst)`) || []),
  ];
  const actualSeries = [
    ...(overview?.monthlyRevenue?.map((m: any) => m.total) || []),
    ...(overview?.forecast?.map(() => null) || []),
  ];
  const forecastSeries = [
    ...(overview?.monthlyRevenue?.map(() => null) || []),
    ...(overview?.forecast?.map((f: any) => f.projected) || []),
  ];

  const revenueData = {
    labels: revenueLabels.length ? revenueLabels : ['No Data'],
    datasets: [
      {
        label: 'Actual Revenue',
        data: actualSeries.length ? actualSeries : [0],
        borderColor: '#0d6dfd',
        backgroundColor: 'rgba(13, 109, 253, 0.1)',
        fill: true,
        tension: 0.3,
      },
      {
        label: 'Projected Forecast',
        data: forecastSeries.length ? forecastSeries : [0],
        borderColor: '#10b981',
        backgroundColor: 'rgba(16, 185, 129, 0.1)',
        borderDash: [5, 5],
        fill: true,
        tension: 0.3,
      },
    ],
  };

  const orderStatusData = {
    labels: overview?.orderStatus?.length ? overview.orderStatus.map((s: any) => s._id || 'unknown') : ['No Orders'],
    datasets: [
      {
        data: overview?.orderStatus?.length ? overview.orderStatus.map((s: any) => s.count) : [1],
        backgroundColor: ['#10b981', '#f59e0b', '#3b82f6', '#ef4444', '#64748b', '#8b5cf6'],
        borderWidth: 0,
      },
    ],
  };

  const customerData = {
    labels: overview?.customerGrowth?.length ? overview.customerGrowth.map((c: any) => c._id) : ['No Data'],
    datasets: [
      {
        label: 'New Customers',
        data: overview?.customerGrowth?.length ? overview.customerGrowth.map((c: any) => c.count) : [0],
        borderColor: 'var(--brand-primary)',
        backgroundColor: 'transparent',
        borderWidth: 3,
        tension: 0.3,
      },
    ],
  };

  const categoryData = {
    labels: overview?.categorySales?.length ? overview.categorySales.map((c: any) => c._id) : ['No Sales'],
    datasets: [
      {
        label: 'Sales (INR)',
        data: overview?.categorySales?.length ? overview.categorySales.map((c: any) => c.total) : [0],
        backgroundColor: ['var(--brand-primary)', '#0d6dfd', '#f59e0b', '#ef4444', '#64748b', '#10b981'],
      },
    ],
  };

  return (
    <div className="p-5 min-h-screen font-sans">
      <div className="flex flex-wrap justify-between items-center gap-4 mb-5">
        <h2 className="text-2xl font-semibold m-0 text-gray-800">Business Intelligence Overview</h2>

        <div className="flex flex-wrap gap-2">
          {[
            { d: 7, label: '7 Days' },
            { d: 30, label: '30 Days' },
            { d: 90, label: '90 Days' },
            { d: 365, label: '1 Year' },
          ].map((r) => (
            <button
              key={r.d}
              onClick={() => setDays(r.d)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition ${
                days === r.d ? 'bg-brand-primary text-white' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Role Dashboard Switcher */}
      <div className="flex flex-wrap gap-2 mb-5">
        {ROLE_DASHBOARDS.map((r) => (
          <button
            key={r.key}
            onClick={() => setSelectedRole(r.key)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition ${
              selectedRole === r.key
                ? 'bg-brand-primary/10 border-brand-primary text-brand-primary'
                : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            {r.label} View
          </button>
        ))}
      </div>

      {/* Role KPI Cards (Real Tenant DB Data) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-7.5">
        {loading && roleKpis.length === 0 ? (
          <div className="col-span-full p-8 text-center text-gray-400">Loading tenant metrics...</div>
        ) : (
          roleKpis.map((item, idx) => (
            <div key={idx} className="h-[120px] bg-white rounded-xl border border-gray-100 shadow-sm flex flex-col justify-center items-center text-center p-4">
              <p className="text-2xl font-bold m-0 text-gray-800">
                {item.format === 'currency'
                  ? `₹ ${Number(item.value || 0).toLocaleString()}`
                  : item.format === 'percent'
                  ? `${item.value}%`
                  : Number(item.value || 0).toLocaleString()}
              </p>
              <p className="text-sm text-gray-500 mt-1 mb-0">{item.label}</p>
              {item.delta && <span className="text-[11px] font-semibold text-emerald-600 mt-0.5">{item.delta}</span>}
            </div>
          ))
        )}
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-10">
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 h-[420px]">
          <RevenueChart data={revenueData} title="Revenue & 3-Month Forecast" />
        </div>
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 h-[420px]">
          <OrderStatusChart data={orderStatusData} />
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mb-10">
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 h-[420px]">
          <CustomerChart data={customerData} />
        </div>
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 h-[420px]">
          <SalesByCategoryChart data={categoryData} />
        </div>
      </div>

      <Footer />
    </div>
  );
};

export default Dashboard;
