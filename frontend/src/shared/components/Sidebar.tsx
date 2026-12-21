'use client';

import React, { useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  FiHome,
  FiUsers,
  FiUserCheck,
  FiBriefcase,
  FiTrendingUp,
  FiFileText,
  FiPackage,
  FiLayers,
  FiShoppingBag,
  FiCreditCard,
  FiCheckSquare,
  FiLifeBuoy,
  FiBookOpen,
  FiMail,
  FiPieChart,
  FiZap,
  FiBarChart2,
  FiCpu,
  FiShield,
  FiSettings,
  FiSearch,
  FiMessageCircle,
} from 'react-icons/fi';
import { useAuth } from '@/providers/AuthProvider';
import { getBackendAssetUrl } from '@/core/api/client';

interface SidebarProps {
  isOpen: boolean;
}

interface NavItem {
  name: string;
  path: string;
  icon: React.ReactNode;
  roles?: string[]; // omit for all roles
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const ALL_ADMIN_ROLES = ['super_admin', 'Organization Owner', 'admin', 'CEO'];

const Sidebar: React.FC<SidebarProps> = ({ isOpen }) => {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const [filterText, setFilterText] = useState('');

  const role = user?.role || 'Viewer';

  const dashboardPath =
    role === 'CEO'
      ? '/dashboard/ceo'
      : role === 'Sales'
      ? '/dashboard/sales'
      : role === 'Manager'
      ? '/dashboard/manager'
      : role === 'Support'
      ? '/dashboard/support'
      : '/dashboard';

  const sections: NavSection[] = useMemo(
    () => [
      {
        title: 'Overview',
        items: [
          { name: 'Dashboard', path: dashboardPath, icon: <FiHome /> },
          {
            name: 'Analytics',
            path: '/analytics',
            icon: <FiBarChart2 />,
            roles: [...ALL_ADMIN_ROLES, 'Manager', 'Accountant', 'Marketing', 'Viewer'],
          },
          {
            name: 'Reports',
            path: '/reports',
            icon: <FiPieChart />,
            roles: [...ALL_ADMIN_ROLES, 'Manager', 'Accountant', 'Marketing', 'Viewer'],
          },
        ],
      },
      {
        title: 'CRM & Sales',
        items: [
          { name: 'Leads', path: '/leads', icon: <FiTrendingUp />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Marketing', 'Employee', 'Viewer'] },
          { name: 'Contacts', path: '/contacts', icon: <FiUserCheck />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Support', 'Viewer'] },
          { name: 'Customers', path: '/customers', icon: <FiUsers />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Support', 'Accountant', 'Marketing', 'Employee', 'Viewer'] },
          { name: 'Accounts', path: '/accounts', icon: <FiBriefcase />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Support', 'Accountant', 'Marketing', 'Viewer'] },
          { name: 'Pipeline', path: '/pipeline', icon: <FiTrendingUp />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Viewer'] },
          { name: 'Quotations', path: '/quotations', icon: <FiFileText />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Accountant', 'Viewer'] },
          { name: 'Contracts', path: '/contracts', icon: <FiFileText />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Accountant', 'Viewer'] },
        ],
      },
      {
        title: 'Operations & Finance',
        items: [
          { name: 'Products', path: '/products', icon: <FiPackage />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Viewer'] },
          { name: 'Inventory', path: '/inventory', icon: <FiLayers />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Viewer'] },
          { name: 'Orders', path: '/orders', icon: <FiShoppingBag />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Accountant', 'Viewer'] },
          { name: 'Invoices & GST', path: '/invoices', icon: <FiCreditCard />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Accountant', 'Viewer'] },
        ],
      },
      {
        title: 'Support & Work',
        items: [
          { name: 'Tickets', path: '/tickets', icon: <FiLifeBuoy />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Support', 'Employee', 'Viewer'] },
          { name: 'Tasks & Calendar', path: '/tasks', icon: <FiCheckSquare />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Support', 'Employee', 'Viewer'] },
          { name: 'Knowledge Base', path: '/kb', icon: <FiBookOpen /> },
          { name: 'Support Portal', path: '/support', icon: <FiMessageCircle /> },
        ],
      },
      {
        title: 'Marketing & AI',
        items: [
          { name: 'Campaigns & Email', path: '/email', icon: <FiMail />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Marketing'] },
          { name: 'Segments', path: '/segments', icon: <FiPieChart />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Marketing'] },
          { name: 'Workflows', path: '/workflows', icon: <FiZap />, roles: [...ALL_ADMIN_ROLES, 'Manager'] },
          { name: 'AI Assistant', path: '/ai', icon: <FiCpu />, roles: [...ALL_ADMIN_ROLES, 'Manager', 'Sales', 'Support'] },
        ],
      },
      {
        title: 'Administration',
        items: [
          { name: 'Admin Panel', path: '/admin', icon: <FiShield />, roles: ['super_admin', 'Organization Owner', 'admin', 'Manager'] },
          { name: 'Settings', path: '/settings', icon: <FiSettings /> },
        ],
      },
    ],
    [dashboardPath]
  );

  const visibleSections = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return sections
      .map((sec) => ({
        ...sec,
        items: sec.items.filter((item) => {
          const roleOk = !item.roles || item.roles.includes(role);
          const queryOk = !q || item.name.toLowerCase().includes(q);
          return roleOk && queryOk;
        }),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [sections, role, filterText]);

  const isItemActive = (path: string) => {
    if (path === '/') return pathname === '/';
    return pathname === path || pathname?.startsWith(`${path}/`);
  };

  return (
    <aside
      className={`flex flex-col bg-[#1b1c20] text-zinc-100 rounded-2xl border border-white/10 shadow-xl transition-all duration-300 ease-in-out my-2.5 ml-2 shrink-0 ${
        isOpen ? 'w-[240px] px-3 py-4' : 'w-[68px] px-2 py-4'
      }`}
      style={{ height: 'calc(100vh - 24px)' }}
    >
      {/* User Profile Card */}
      <div
        onClick={() => router.push('/profile')}
        title={user?.name || 'Profile'}
        className={`cursor-pointer mb-3 flex items-center gap-3 p-2 rounded-xl transition-colors hover:bg-white/10 ${
          !isOpen ? 'justify-center' : ''
        }`}
      >
        {user?.avatar ? (
          <img
            src={getBackendAssetUrl(user.avatar)}
            alt="Profile"
            className="w-9 h-9 rounded-full object-cover border-2 border-brand-primary shrink-0"
          />
        ) : (
          <div className="w-9 h-9 bg-brand-primary text-white rounded-full flex items-center justify-center text-sm font-bold shrink-0">
            {user?.name?.charAt(0).toUpperCase() || 'U'}
          </div>
        )}

        {isOpen && (
          <div className="min-w-0 flex-1">
            <div className="font-bold text-sm text-white truncate">{user?.name || 'User'}</div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-brand-primary truncate">
              {role}
            </div>
          </div>
        )}
      </div>

      {/* Quick Search */}
      {isOpen && (
        <div className="relative mb-3">
          <FiSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 text-xs" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Quick jump..."
            className="w-full bg-white/5 border border-white/10 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-brand-primary"
          />
        </div>
      )}

      {/* Navigation Sections */}
      <nav className="flex-1 overflow-y-auto space-y-4 pr-0.5">
        {visibleSections.map((sec) => (
          <div key={sec.title} className="space-y-1">
            {isOpen && (
              <div className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                {sec.title}
              </div>
            )}
            {sec.items.map((item) => {
              const active = isItemActive(item.path);
              return (
                <button
                  key={item.path}
                  type="button"
                  title={!isOpen ? item.name : undefined}
                  onClick={() => router.push(item.path)}
                  className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer border-0 text-left ${
                    !isOpen ? 'justify-center' : ''
                  } ${
                    active
                      ? 'bg-brand-primary text-white shadow-md'
                      : 'bg-transparent text-zinc-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="text-base shrink-0">{item.icon}</span>
                  {isOpen && <span className="truncate">{item.name}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
};

export default Sidebar;
