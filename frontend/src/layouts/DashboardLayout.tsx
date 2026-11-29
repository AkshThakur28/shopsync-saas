import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  ShoppingCart,
  Store,
  UserCircle,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { SampleModeNotice } from '../components/DataStates';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getInitials } from '../utils/format';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/stores', label: 'Stores', icon: Store },
  { to: '/products', label: 'Products', icon: Package },
  { to: '/orders', label: 'Orders', icon: ShoppingCart },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/sync', label: 'Synchronization', icon: RefreshCw },
  { to: '/team', label: 'Team Members', icon: UsersRound },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const ROUTE_META: Record<string, { title: string; breadcrumb: string[] }> = {
  '/': { title: 'Overview', breadcrumb: ['Workspace', 'Overview'] },
  '/stores': { title: 'Stores', breadcrumb: ['Workspace', 'Stores'] },
  '/products': { title: 'Products', breadcrumb: ['Catalog', 'Products'] },
  '/orders': { title: 'Orders', breadcrumb: ['Sales', 'Orders'] },
  '/customers': { title: 'Customers', breadcrumb: ['Audience', 'Customers'] },
  '/sync': { title: 'Synchronization', breadcrumb: ['Operations', 'Synchronization'] },
  '/team': { title: 'Team Members', breadcrumb: ['Organization', 'Team Members'] },
  '/settings': { title: 'Settings', breadcrumb: ['Organization', 'Settings'] },
};

interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  read: boolean;
  to: string;
}

const SAMPLE_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'n1',
    title: 'Kanso Objects CA order sync throttled',
    detail: 'Shopify GraphQL returned 429 on page 4. Retry available.',
    time: '7h ago',
    read: false,
    to: '/sync',
  },
  {
    id: 'n2',
    title: 'Kanso Home US full sync completed',
    detail: '412 records synchronized across products, orders, and customers.',
    time: '16m ago',
    read: false,
    to: '/sync',
  },
  {
    id: 'n3',
    title: 'New team invitation pending',
    detail: 'Jonas Bergstrom has not yet accepted the Member invite.',
    time: '2d ago',
    read: true,
    to: '/team',
  },
];

export function DashboardLayout() {
  const {
    user,
    business,
    workspaces,
    dataMode,
    logout,
    switchWorkspace,
    setDataMode,
  } = useAuth();
  const { addToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const dropdownRef = useRef<HTMLDivElement>(null);

  const routeInfo = ROUTE_META[location.pathname] || {
    title: 'Overview',
    breadcrumb: ['Workspace', 'Overview'],
  };

  // Notifications are illustrative and exist only in sample mode.
  useEffect(() => {
    setNotifications(dataMode === 'sample' ? SAMPLE_NOTIFICATIONS : []);
  }, [dataMode]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    setMobileMenuOpen(false);
    setWorkspaceOpen(false);
    setProfileOpen(false);
    setNotificationsOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setWorkspaceOpen(false);
        setProfileOpen(false);
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    if (!q) return;
    if (q.startsWith('#')) {
      navigate(`/orders?q=${encodeURIComponent(q)}`);
    } else if (q.includes('@')) {
      navigate(`/customers?q=${encodeURIComponent(q)}`);
    } else {
      navigate(`/products?q=${encodeURIComponent(q)}`);
    }
  };

  const handleLogout = async () => {
    await logout();
    addToast({
      variant: 'info',
      title: 'Signed out',
      description: 'Your ShopSync session has been closed safely.',
    });
    navigate('/login', { replace: true });
  };

  const handleSwitchWorkspace = async (workspaceId: string) => {
    if (workspaceId === business?.id) return;
    try {
      await switchWorkspace(workspaceId);
      addToast({
        variant: 'info',
        title: 'Workspace switched',
        description: `Active workspace: ${workspaces.find((w) => w.id === workspaceId)?.name}`,
      });
    } catch (err) {
      addToast({
        variant: 'error',
        title: 'Unable to switch workspace',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    }
  };

  const handleSwitchToApi = async () => {
    await setDataMode('api');
    navigate('/login');
  };

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const renderNavLinks = (collapsed: boolean) => (
    <nav aria-label="Primary navigation" className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            title={collapsed ? item.label : undefined}
            className={({ isActive }) =>
              `group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              } ${collapsed ? 'justify-center px-2' : ''}`
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-teal-300' : 'text-slate-400 group-hover:text-slate-600'
                  }`}
                  aria-hidden="true"
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </>
            )}
          </NavLink>
        );
      })}
    </nav>
  );

  const renderSidebarFooter = (collapsed: boolean) => (
    <div className="border-t border-slate-200 p-3">
      <Link
        to="/settings"
        aria-label="Account and workspace settings"
        className={`flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-slate-100 ${
          collapsed ? 'justify-center' : ''
        }`}
      >
        {user?.avatarUrl ? (
          <img
            src={user.avatarUrl}
            alt={user.fullName}
            referrerPolicy="no-referrer"
            className="h-8 w-8 shrink-0 rounded-full object-cover border border-slate-200"
          />
        ) : (
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700">
            {getInitials(user?.fullName || 'User')}
          </div>
        )}
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-slate-900">
              {user?.fullName || 'Account'}
            </p>
            <p className="truncate text-[11px] text-slate-500">
              {business?.name || 'Workspace'}
            </p>
          </div>
        )}
      </Link>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F8F9FA] text-slate-900">
      {/* Desktop Sidebar */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div
          className={`flex h-15 items-center border-b border-slate-200 px-4 ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <Link to="/" aria-label="ShopSync home">
            <BrandLogo collapsed={sidebarCollapsed} />
          </Link>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {sidebarCollapsed && (
          <div className="flex justify-center border-b border-slate-100 py-2">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {renderNavLinks(sidebarCollapsed)}
        {renderSidebarFooter(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation menu"
        >
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-4">
              <BrandLogo />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Mobile Quick Search & Workspace Selector */}
            <div className="space-y-2.5 border-b border-slate-200 px-3 py-3">
              <form
                onSubmit={(e) => {
                  handleGlobalSearch(e);
                  setMobileMenuOpen(false);
                }}
                className="relative"
              >
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search..."
                  aria-label="Mobile search"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </form>

              <div>
                <label htmlFor="mobile-workspace-select" className="sr-only">
                  Select business workspace
                </label>
                <select
                  id="mobile-workspace-select"
                  value={business?.id || ''}
                  onChange={(e) => void handleSwitchWorkspace(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none"
                >
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {renderNavLinks(false)}
            {renderSidebarFooter(false)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Navigation Header */}
        <header className="sticky top-0 z-30 flex h-14 sm:h-15 items-center justify-between gap-2 sm:gap-4 border-b border-slate-200 bg-white px-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <div className="hidden items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap xl:flex">
                <span>{routeInfo.breadcrumb[0]}</span>
                <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                <span className="font-medium text-slate-700">{routeInfo.breadcrumb[1]}</span>
              </div>
              <h1 className="truncate text-sm font-semibold text-slate-900 xl:hidden">
                {routeInfo.title}
              </h1>
            </div>
          </div>

          <div ref={dropdownRef} className="flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Quick Search */}
            <form onSubmit={handleGlobalSearch} className="relative hidden lg:block">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search..."
                aria-label="Search products, orders, or customers"
                className="w-48 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 transition-colors focus:border-teal-600 focus:bg-white focus:outline-none xl:w-64"
              />
            </form>

            {/* Business / Workspace Selector */}
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceOpen((o) => !o);
                  setNotificationsOpen(false);
                  setProfileOpen(false);
                }}
                aria-expanded={workspaceOpen}
                aria-label="Select business workspace"
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span className="max-w-[140px] truncate xl:max-w-[165px]">
                  {business?.name || 'Workspace'}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              </button>

              {workspaceOpen && (
                <div className="absolute right-0 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg">
                  <div className="border-b border-slate-100 px-3 py-2 text-[11px] font-medium text-slate-500">
                    Switch workspace
                  </div>
                  {workspaces.map((ws) => {
                    const isCurrent = ws.id === business?.id;
                    return (
                      <button
                        key={ws.id}
                        type="button"
                        onClick={() => {
                          setWorkspaceOpen(false);
                          void handleSwitchWorkspace(ws.id);
                        }}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">{ws.name}</p>
                          <p className="truncate text-[11px] text-slate-500">
                            {ws.slug}
                          </p>
                        </div>
                        {isCurrent && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen((o) => !o);
                  setWorkspaceOpen(false);
                  setProfileOpen(false);
                }}
                aria-expanded={notificationsOpen}
                aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
                className="relative rounded-lg border border-slate-200 bg-white p-2 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-teal-700 px-1 font-mono text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="fixed left-3 right-3 top-16 z-50 rounded-xl border border-slate-200 bg-white shadow-lg sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-1.5 sm:w-80">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-900">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="text-xs font-medium text-teal-700 hover:text-teal-800"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-slate-100">
                    {notifications.length === 0 && (
                      <p className="px-4 py-6 text-center text-xs text-slate-500">
                        No notifications
                      </p>
                    )}
                    {notifications.map((note) => (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => {
                          setNotifications((prev) =>
                            prev.map((n) => (n.id === note.id ? { ...n, read: true } : n))
                          );
                          setNotificationsOpen(false);
                          navigate(note.to);
                        }}
                        className={`block w-full px-4 py-3 text-left transition-colors hover:bg-slate-50 ${
                          note.read ? 'opacity-70' : 'bg-teal-50/20'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-xs font-medium text-slate-900">{note.title}</p>
                          <span className="shrink-0 font-mono text-[11px] text-slate-400">
                            {note.time}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">{note.detail}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setWorkspaceOpen(false);
                  setNotificationsOpen(false);
                }}
                aria-expanded={profileOpen}
                aria-label="Open account menu"
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white py-1 pl-1.5 pr-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                {user?.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.fullName}
                    referrerPolicy="no-referrer"
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-[10px] font-semibold text-slate-700">
                    {getInitials(user?.fullName || 'U')}
                  </div>
                )}
                <span className="hidden max-w-[110px] truncate xl:inline">
                  {user?.fullName || 'Account'}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg">
                  <div className="border-b border-slate-100 px-3.5 py-2.5">
                    <p className="truncate text-xs font-semibold text-slate-900">
                      {user?.fullName}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
                    <p className="mt-1 text-[11px] font-medium text-slate-600">
                      Role: {user?.role}
                    </p>
                  </div>
                  <Link
                    to="/settings"
                    className="flex items-center gap-2.5 px-3.5 py-2 text-xs text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    <UserCircle className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    Profile & settings
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs text-red-700 transition-colors hover:bg-red-50/70"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {dataMode === 'sample' && <SampleModeNotice onSwitchToApi={handleSwitchToApi} />}

        {/* Main Content Viewport */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {/* Remount pages when the tenant changes so no data from the previous one remains */}
          <Outlet key={business?.id} />
        </main>
      </div>
    </div>
  );
}
