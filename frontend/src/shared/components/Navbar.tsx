'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useEffect } from 'react';
import { FaBell, FaEnvelope, FaUserCircle, FaSignOutAlt, FaSearch } from 'react-icons/fa';
import { useAuth } from '@/providers/AuthProvider';
import apiClient, { getBackendAssetUrl } from '@/core/api/client';

const Navbar = () => {
    const router = useRouter();
    const { logout, user } = useAuth();
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<any>(null);
    const [isSearchOpen, setIsSearchOpen] = useState(false);

    // Debounced global search
    useEffect(() => {
        const trimmed = searchQuery.trim();
        if (trimmed.length < 2) {
            setSearchResults(null);
            return;
        }
        const timer = setTimeout(async () => {
            try {
                const res = await apiClient.get(`/search?q=${encodeURIComponent(trimmed)}`);
                setSearchResults(res.data);
                setIsSearchOpen(true);
            } catch {
                setSearchResults(null);
            }
        }, 300);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    // Close dropdown on click outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            const dropdown = document.getElementById('profile-dropdown');
            if (dropdown && !dropdown.contains(event.target as Node)) {
                setIsDropdownOpen(false);
            }
            const searchBox = document.getElementById('global-search-box');
            if (searchBox && !searchBox.contains(event.target as Node)) {
                setIsSearchOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, []);

    return (
        <nav className="sticky top-0 z-[1000] h-[70px] flex items-center justify-between px-10 bg-white shadow-sm rounded-2xl m-[-5px]">
            <Link href="/" className="text-2xl font-bold no-underline cursor-pointer mr-5">
                <h2 className="m-0 text-brand-primary">prodify</h2>
            </Link>

            {/* Global Search */}
            <div id="global-search-box" className="relative flex-1 max-w-md mx-4 hidden sm:block">
                <div className="relative flex items-center">
                    <FaSearch className="absolute left-3.5 text-gray-400 text-sm" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onFocus={() => searchResults && setIsSearchOpen(true)}
                        placeholder="Search customers, leads, deals, invoices..."
                        className="w-full pl-9 pr-4 py-2 text-sm bg-gray-100 rounded-xl outline-none focus:bg-white focus:ring-2 focus:ring-brand-primary/30 transition-all"
                    />
                </div>
                {isSearchOpen && searchResults && (
                    <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-gray-200 rounded-xl shadow-xl z-[1002] max-h-80 overflow-y-auto p-2 text-sm">
                        {[
                            { key: 'customers', label: 'Customers', route: '/customers', titleKey: 'name', subKey: 'email' },
                            { key: 'leads', label: 'Leads', route: '/leads', titleKey: 'name', subKey: 'company' },
                            { key: 'deals', label: 'Deals', route: '/pipeline', titleKey: 'title', subKey: 'stage' },
                            { key: 'invoices', label: 'Invoices', route: '/invoices', titleKey: 'invoiceNumber', subKey: 'status' },
                            { key: 'tickets', label: 'Tickets', route: '/tickets', titleKey: 'subject', subKey: 'ticketNumber' },
                            { key: 'contracts', label: 'Contracts', route: '/contracts', titleKey: 'title', subKey: 'status' },
                        ].map((group) => {
                            const items = searchResults[group.key] || [];
                            if (items.length === 0) return null;
                            return (
                                <div key={group.key} className="mb-2 last:mb-0">
                                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                                        {group.label}
                                    </div>
                                    {items.map((item: any) => (
                                        <button
                                            key={item._id}
                                            type="button"
                                            onClick={() => {
                                                setIsSearchOpen(false);
                                                setSearchQuery('');
                                                router.push(group.route);
                                            }}
                                            className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-gray-50 flex items-center justify-between gap-2"
                                        >
                                            <span className="font-medium text-gray-800 truncate">{item[group.titleKey]}</span>
                                            <span className="text-xs text-gray-400 truncate">{item[group.subKey] || ''}</span>
                                        </button>
                                    ))}
                                </div>
                            );
                        })}
                        {Object.values(searchResults).every((arr: any) => !arr || arr.length === 0) && (
                            <div className="px-3 py-4 text-center text-gray-400 text-xs">No matching records found</div>
                        )}
                    </div>
                )}
            </div>

            <ul className="flex items-center gap-6 list-none">
                <li>
                    <Link href="/messages" className="text-[#222121] text-lg flex items-center gap-2 transition-all cursor-pointer">
                        <FaEnvelope size={20} />
                    </Link>
                </li>
                <li>
                    <Link href="/notifications" className="text-[#222121] text-lg flex items-center gap-2 transition-all cursor-pointer">
                        <FaBell size={20} />
                    </Link>
                </li>

                <li className="relative" id="profile-dropdown">
                    <div
                        className="text-[32px] text-black rounded-full cursor-pointer relative"
                        onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                        onMouseEnter={() => setIsDropdownOpen(true)}
                        onMouseLeave={() => setIsDropdownOpen(false)}
                    >
                        {user?.avatar ? (
                            <img
                                src={getBackendAssetUrl(user.avatar)}
                                alt="Profile"
                                className="w-10 h-10 rounded-full object-cover cursor-pointer border-2 border-brand-primary"
                            />
                        ) : (
                            <FaUserCircle
                                size={40}
                                className="cursor-pointer text-brand-primary"
                            />
                        )}

                        {isDropdownOpen && (
                            <div className="absolute top-full right-0 z-[1001] pt-2.5">
                                <div className="bg-white border border-gray-200 rounded-lg shadow-lg min-w-[180px] overflow-hidden">
                                    <div className="p-4 border-b border-gray-100 text-center bg-gray-50/30">
                                        <div className="font-bold text-gray-800 text-sm italic">{user?.name || "User"}</div>
                                        <div className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">{user?.email || "Guest"}</div>
                                    </div>
                                    <div
                                        className="flex items-center gap-3 p-3 text-gray-700 text-sm font-bold cursor-pointer hover:bg-brand-primary/5 hover:text-brand-primary transition-all pb-3"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            router.push('/profile');
                                            setIsDropdownOpen(false);
                                        }}
                                    >
                                        <FaUserCircle size={14} className="opacity-70" />
                                        Profile Details
                                    </div>
                                    <div
                                        className="flex items-center gap-3 p-3 text-red-500 text-sm font-bold cursor-pointer hover:bg-red-50 transition-all pt-3 border-t border-gray-50"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            logout();
                                            router.push('/login');
                                            setIsDropdownOpen(false);
                                        }}
                                    >
                                        <FaSignOutAlt size={14} />
                                        Logout
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </li>
            </ul>
        </nav>
    );
};

export default Navbar;
