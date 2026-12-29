import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { User, NavItem as NavItemType, Role, HelpRequest, Notification } from '../../types';
import { ICONS } from '../../constants';
import Avatar from './Avatar';
import ToggleSwitch from './ToggleSwitch';
import { useDialogFocus } from '../../src/contexts/FeedbackContext';

interface LayoutProps {
  children: React.ReactNode;
  currentUser: User;
  onLogout: () => void;
  navItems: NavItemType[];
  activeView: string;
  setActiveView: (view: string) => void;
  onHomeClick: () => void;
  helpRequests: HelpRequest[];
  onRequestHelp: (query: string) => void;
  onResolveHelpRequest: (userId: string) => void;
  onGlobalSearch: (term: string) => void;
  theme: 'light' | 'dark';
  setTheme: (theme: 'light' | 'dark') => void;
  notifications: Notification[];
  onMarkNotificationAsRead: (notificationId: string) => void;
  onUpdateTaskStatus: (notificationId: string, taskStatus: 'pending' | 'done') => void;
  onReplyToNotification: (notificationId: string, replyMessage: string) => void;
  isLive?: boolean;
  onCheckOut?: () => void;
  totalCasesCount?: number;
  onExportBackup?: () => void;
  hideSidebar?: boolean;
}

const NavItem: React.FC<{
    item: NavItemType,
    activeView: string,
    setActiveView: (view: string) => void,
    totalCasesCount?: number,
    onClose?: () => void,
}> = ({ item, activeView, setActiveView, totalCasesCount, onClose }) => {
    // Hooks run before any early return (rules of hooks).
    const hasChildren = useMemo(() => item.children && item.children.length > 0, [item.children]);
    const isChildActive = useMemo(() => {
        if (!hasChildren) return false;
        return item.children!.some(child => child.view === activeView);
    }, [hasChildren, item.children, activeView]);

    const [isOpen, setIsOpen] = useState(isChildActive);

    useEffect(() => {
        if (isChildActive) {
            setIsOpen(true);
        }
    }, [isChildActive]);

    if (item.isHeading) {
        return <h3 className="px-5 pt-5 pb-1.5 text-[11px] font-medium tracking-[0.02em] text-white/40">{item.label}</h3>
    }

    const isDirectlyActive = activeView === item.view;
    const isActive = isDirectlyActive || isChildActive;

    const handleClick = () => {
        if (hasChildren) {
            setIsOpen(prev => !prev);
        } else if (item.view) {
            setActiveView(item.view);
            onClose?.();
        }
    };

    const iconClasses = `h-[18px] w-[18px] mr-2.5 shrink-0 ${isActive ? 'text-[var(--color-sidebar-active)]' : 'text-[var(--color-sidebar-text)] group-hover:text-white'}`;

    return (
        <li className="my-0.5 px-2">
            <button
                onClick={handleClick}
                aria-current={isDirectlyActive ? 'page' : undefined}
                className={`w-full flex items-center px-3 py-[7px] text-[13.5px] rounded-md text-left group relative ${isActive ? 'text-white font-medium bg-white/[0.08]' : 'text-[var(--color-sidebar-text)] hover:text-white hover:bg-white/5'}`}
            >
               {isActive && <div className="absolute -left-2 top-1/2 -translate-y-1/2 h-4 w-[2px] bg-[var(--color-sidebar-active)]"></div>}
                {item.icon && item.icon(iconClasses)}
                <span className="flex-grow">{item.label}</span>
                {item.view === 'cases' && totalCasesCount && totalCasesCount > 0 ? (
                    <span className="ml-auto mr-1 font-mono text-[11px] text-white/50">
                        {totalCasesCount.toLocaleString()}
                    </span>
                ) : null}
                {hasChildren && ICONS.chevronDown(`w-4 h-4 transition-transform shrink-0 ${isOpen ? 'rotate-180' : ''}`)}
            </button>
            {hasChildren && isOpen && (
                 <ul className="pl-6 py-1 ml-2 mt-1 space-y-0.5 border-l border-white/10">
                    {item.children!.map((child, index) => {
                         const isChildLinkActive = activeView === child.view;
                        return (
                             <li key={index}>
                                <button
                                    onClick={() => { if (child.view) { setActiveView(child.view); onClose?.(); } }}
                                    aria-current={isChildLinkActive ? 'page' : undefined}
                                    className={`w-full text-left px-3 py-1.5 text-[12px] rounded-lg flex items-center transition-colors duration-150 ${
                                        isChildLinkActive
                                        ? 'text-[var(--color-sidebar-active)] font-semibold'
                                        : 'text-[var(--color-sidebar-text)] hover:text-white'
                                    }`}
                                >
                                {child.label}
                                </button>
                             </li>
                        );
                    })}
                </ul>
            )}
        </li>
    )
}

const Sidebar: React.FC<{
    navItems: NavItemType[],
    activeView: string,
    setActiveView: (view: string) => void,
    onHomeClick: () => void,
    currentUser: User,
    onRequestHelp: () => void,
    totalCasesCount?: number,
    onClose?: () => void,
}> = ({ navItems, activeView, setActiveView, onHomeClick, currentUser, onRequestHelp, totalCasesCount, onClose }) => {
    
    const filteredNavItems = useMemo(() => {
        const filterItems = (items: NavItemType[]): NavItemType[] => {
            return items
                .filter(item => !item.roles || item.roles.includes(currentUser.role))
                .map(item => {
                    if (item.children) {
                        return { ...item, children: filterItems(item.children) };
                    }
                    return item;
                })
                .filter(item => !item.children || item.children.length > 0);
        };
        return filterItems(navItems);
    }, [navItems, currentUser.role]);

    return (
        <>
             <div className="flex items-center justify-between px-4 h-14 border-b border-white/10">
                <button onClick={onHomeClick} className="flex items-center space-x-2.5">
                    <div className="p-1.5 rounded-md bg-[var(--color-accent)]">
                        <svg aria-hidden="true" className="w-5 h-5" viewBox="0 0 24 24" fill="none">
                          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10c1.85 0 3.58-.5 5.07-1.38" stroke="white" strokeWidth="2" strokeLinecap="round"/>
                          <path d="M8 12l3 3 8-8" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                    </div>
                    <span className="text-[15px] font-semibold tracking-tight text-white">RecoVantage</span>
                </button>
              </div>
            <nav className="rv-nav-scroll min-h-0 flex-1 overflow-y-auto pt-2">
                <ul className="pb-8">
                    {filteredNavItems.map((item, index) => (
                        <NavItem key={index} item={item} activeView={activeView} setActiveView={setActiveView} totalCasesCount={totalCasesCount} onClose={onClose} />
                    ))}
                </ul>
            </nav>
            <div className="shrink-0 p-3 border-t border-white/10">
              <button onClick={onRequestHelp} className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg text-[var(--color-sidebar-text)] hover:text-white hover:bg-white/5 transition-colors duration-150">
                {ICONS.help('w-4 h-4')}
                <span>Request assistance</span>
              </button>
            </div>
        </>
    );
}

const Header: React.FC<{
    currentUser: User,
    onLogout: () => void,
    onGlobalSearch: (term: string) => void;
    theme: 'light' | 'dark';
    setTheme: (theme: 'light' | 'dark') => void;
    onToggleSidebar: () => void;
    notifications: Notification[];
    helpRequests: HelpRequest[];
    onResolveHelpRequest: (userId: string) => void;
    onMarkNotificationAsRead: (notificationId: string) => void;
    onUpdateTaskStatus: (notificationId: string, taskStatus: 'pending' | 'done') => void;
    onReplyToNotification: (notificationId: string, replyMessage: string) => void;
    isLive?: boolean;
    onCheckOut?: () => void;
    onExportBackup?: () => void;
    lang: 'en' | 'ar';
    onToggleLang: () => void;
}> = ({ currentUser, onLogout, onGlobalSearch, theme, setTheme, onToggleSidebar, notifications, helpRequests, onResolveHelpRequest, onMarkNotificationAsRead, onUpdateTaskStatus, onReplyToNotification, isLive, onCheckOut, onExportBackup, lang, onToggleLang }) => {
    const [showHelpRequests, setShowHelpRequests] = useState(false);
    const [showOfficerNotifications, setShowOfficerNotifications] = useState(false);
    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const [currentTime, setCurrentTime] = useState(new Date());
    const [replyMessages, setReplyMessages] = useState<Record<string, string>>({});
    const [showCheckoutConfirm, setShowCheckoutConfirm] = useState(false);

    const profileRef = useRef<HTMLDivElement>(null);
    const helpRequestsRef = useRef<HTMLDivElement>(null);
    const officerNotificationsRef = useRef<HTMLDivElement>(null);
    
    const isAdmin = currentUser.role === Role.ADMIN;
    
    const [globalSearchTerm, setGlobalSearchTerm] = useState('');

    const handleSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onGlobalSearch(globalSearchTerm);
        setGlobalSearchTerm('');
    };
    
    useEffect(() => {
        const timer = setInterval(() => setCurrentTime(new Date()), 1000);
        return () => clearInterval(timer);
    }, []);

    const closeAllDropdowns = useCallback(() => {
        setIsProfileOpen(false);
        setShowHelpRequests(false);
        setShowOfficerNotifications(false);
    }, []);

     useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (profileRef.current && !profileRef.current.contains(event.target as Node)) setIsProfileOpen(false);
            if (helpRequestsRef.current && !helpRequestsRef.current.contains(event.target as Node)) setShowHelpRequests(false);
            if (officerNotificationsRef.current && !officerNotificationsRef.current.contains(event.target as Node)) setShowOfficerNotifications(false);
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') closeAllDropdowns();
        };
        document.addEventListener("mousedown", handleClickOutside);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [closeAllDropdowns]);
    
    const notificationStats = useMemo(() => {
        const pending = helpRequests.filter(r => r.status === 'pending');
        const today = new Date().toISOString().split('T')[0];
        const resolvedByMeToday = helpRequests.filter(r => 
            r.status === 'resolved' && 
            r.resolvedBy === currentUser.id && 
            r.resolvedAt?.startsWith(today)
        ).length;
        return { pending, resolvedByMeToday };
    }, [helpRequests, currentUser.id]);

    const officerNotifications = useMemo(() => {
        return notifications.filter(n => (n.recipientId === currentUser.id || n.recipientId === 'all')).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    }, [notifications, currentUser]);

    const unreadCount = useMemo(() => officerNotifications.filter(n => n.status === 'unread').length, [officerNotifications]);

    const handleReplyChange = (notificationId: string, message: string) => setReplyMessages(prev => ({ ...prev, [notificationId]: message }));

    const handleSendReply = (notificationId: string) => {
        const message = replyMessages[notificationId];
        if (message?.trim()) {
            onReplyToNotification(notificationId, message.trim());
            setReplyMessages(prev => ({ ...prev, [notificationId]: '' }));
        }
    };

    const HeaderButton: React.FC<{onClick?: () => void, children: React.ReactNode, hasBadge?: boolean}> = ({ onClick, children, hasBadge }) => (
        <button onClick={onClick} className="relative grid h-9 w-9 place-items-center rounded-md text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary">
            {children}
            {hasBadge && <span className="absolute top-1 right-1 block h-2.5 w-2.5 rounded-full bg-danger border-2 border-[var(--color-bg-secondary)]"></span>}
        </button>
    );

    return (
        <header className="h-14 flex items-center justify-between px-4 sm:px-6 flex-shrink-0 border-b border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
            <div className="flex items-center gap-4">
              <button onClick={onToggleSidebar} aria-label="Toggle sidebar" className="grid h-9 w-9 place-items-center rounded-md text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary">
                  {ICONS.menu('h-5 w-5')}
              </button>
            </div>
            <div className="flex items-center space-x-2 sm:space-x-4">
              <div className="relative hidden sm:block">
                <form onSubmit={handleSearchSubmit}>
                    <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
                        {ICONS.search('w-4 h-4 text-text-tertiary')}
                    </div>
                    <input 
                        type="text" 
                        placeholder="Search cases..." 
                        value={globalSearchTerm}
                        onChange={e => setGlobalSearchTerm(e.target.value)}
                        className="h-9 w-72 rounded-md pl-10 pr-3 text-sm"
                    />
                </form>
              </div>
              
              {/* Real-time sync indicator */}
              <div className={`hidden sm:flex items-center gap-1.5 text-xs font-medium ${isLive ? 'text-[var(--color-success)]' : 'text-text-tertiary'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${isLive ? 'bg-[var(--color-success)]' : 'bg-[var(--color-border-strong)]'}`} />
                {isLive ? 'Live' : 'Offline'}
              </div>
              {/* Check-out button for officers */}
              {currentUser.role === Role.OFFICER && onCheckOut && (
                <div className="hidden sm:flex items-center gap-2">
                  {showCheckoutConfirm ? (
                    <div role="group" aria-labelledby="checkout-confirm-label" className="flex h-9 items-center gap-2 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3">
                      <p id="checkout-confirm-label" className="text-xs text-text-primary">Confirm check-out?</p>
                      <button
                        onClick={() => { onLogout(); setShowCheckoutConfirm(false); }}
                        className="rounded bg-[var(--color-danger)] px-2 py-0.5 text-xs font-medium text-[var(--color-on-accent)] hover:opacity-90"
                      >
                        Confirm
                      </button>
                      <button
                        onClick={() => setShowCheckoutConfirm(false)}
                        className="text-xs font-medium text-text-secondary hover:underline"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setShowCheckoutConfirm(true)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-3 text-xs font-medium text-text-primary transition-colors hover:bg-[var(--color-bg-tertiary)]"
                    >
                      <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
                      </svg>
                      Check out
                    </button>
                  )}
                </div>
              )}
              {/* Language / RTL toggle */}
              <button
                onClick={onToggleLang}
                title={lang === 'en' ? 'Switch to Arabic (RTL)' : 'Switch to English (LTR)'}
                aria-label={`Switch to ${lang === 'en' ? 'Arabic' : 'English'}`}
                aria-pressed={lang === 'ar'}
                className="hidden h-9 items-center rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2.5 font-mono text-xs font-medium text-text-secondary hover:text-text-primary sm:inline-flex"
              >
                {lang === 'en' ? 'AR' : 'EN'}
              </button>
              {/* Export backup button */}
              {onExportBackup && (
                <button
                  onClick={onExportBackup}
                  title="Export backup"
                  aria-label="Export backup"
                  className="grid h-9 w-9 place-items-center rounded-md text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary"
                >
                  <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                </button>
              )}
              <ToggleSwitch isOn={theme === 'dark'} handleToggle={() => setTheme(theme === 'light' ? 'dark' : 'light')} />
             
              {isAdmin && (
                  <div className="relative" ref={helpRequestsRef}>
                      <HeaderButton onClick={() => setShowHelpRequests(!showHelpRequests)} hasBadge={notificationStats.pending.length > 0}>
                         {ICONS.bell('h-5 w-5')}
                      </HeaderButton>
                      {showHelpRequests && (
                        <div className="absolute right-0 mt-3 w-80 panel z-50 overflow-hidden flex flex-col max-h-[60vh]">
                            <div className="p-4 border-b border-[var(--color-border)]">
                                <h3 className="text-sm font-semibold text-text-primary">Help requests</h3>
                            </div>
                            <div className="overflow-y-auto">
                                {notificationStats.pending.length > 0 ? (
                                    notificationStats.pending.map(req => (
                                        <div key={req.timestamp} className="p-4 border-b border-[var(--color-border)]">
                                            <div className="flex items-start gap-3">
                                                <Avatar name={req.userName} size="sm" />
                                                <div className="flex-1">
                                                    <p className="text-sm font-semibold">{req.userName} <span className="font-normal text-xs text-text-secondary">({req.userRole})</span></p>
                                                    <p className="text-sm mt-1">{req.query}</p>
                                                    <button onClick={() => onResolveHelpRequest(req.userId)} className="mt-2 rounded-md border border-[var(--color-border-strong)] px-2 py-1 text-xs font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)]">Mark resolved</button>
                                                </div>
                                            </div>
                                        </div>
                                    ))
                                ) : (
                                    <p className="p-8 text-center text-sm text-text-secondary">No pending requests.</p>
                                )}
                            </div>
                            <div className="border-t border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-2 text-center">
                                <p className="text-xs text-text-secondary">Resolved today: {notificationStats.resolvedByMeToday}</p>
                            </div>
                        </div>
                      )}
                  </div>
              )}
              {currentUser.role === Role.OFFICER && (
                <div className="relative" ref={officerNotificationsRef}>
                    <HeaderButton onClick={() => setShowOfficerNotifications(prev => !prev)} hasBadge={unreadCount > 0}>
                        {ICONS.bell('h-5 w-5')}
                        {unreadCount > 0 && (
                            <span className="sr-only">{unreadCount} unread notifications</span>
                        )}
                    </HeaderButton>
                    {showOfficerNotifications && (
                        <div className="absolute right-0 mt-3 w-[min(24rem,calc(100vw-1rem))] panel z-50 flex flex-col max-h-[80vh]">
                            <div className="p-4 border-b border-[var(--color-border)]">
                                <h3 className="text-sm font-semibold text-text-primary">Notifications</h3>
                            </div>
                            <div className="overflow-y-auto">
                                {officerNotifications.length > 0 ? (
                                    officerNotifications.map(n => (
                                        <div key={n.id} className={`p-4 border-b border-[var(--color-border)] ${n.status === 'unread' ? 'bg-[var(--color-primary-glow)]' : ''}`}>
                                            <div className="flex justify-between items-start">
                                                <p className="text-sm font-semibold">{n.senderName}</p>
                                                <div className="flex items-center gap-2">
                                                    {n.priority === 'Urgent' && <span className="rounded-sm bg-[var(--color-danger-light)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-danger)]">Urgent</span>}
                                                    {n.isTask && <span className={`rounded-sm px-1.5 py-0.5 text-xs font-medium ${n.taskStatus === 'done' ? 'bg-[var(--color-success-light)] text-[var(--color-success)]' : 'bg-[var(--color-warning-light)] text-[var(--color-warning)]'}`}>{n.taskStatus === 'done' ? 'Done' : 'Pending'}</span>}
                                                </div>
                                            </div>
                                            <p className="text-xs text-text-secondary">{new Date(n.timestamp).toLocaleString()}</p>
                                            <p className="text-sm mt-2">{n.message}</p>
                                            {n.replies && n.replies.map(reply => (
                                                <div key={reply.id} className="mt-2 pl-4 border-l-2 border-[var(--color-border)]">
                                                    <p className="text-xs font-semibold">{reply.senderName === currentUser.name ? "You" : reply.senderName}: <span className="font-normal">{reply.message}</span></p>
                                                </div>
                                            ))}
                                            <div className="mt-3 flex items-center gap-2">
                                                 {n.status === 'unread' && <button onClick={() => onMarkNotificationAsRead(n.id)} className="text-xs font-medium text-text-accent hover:underline">Mark as read</button>}
                                                 {n.isTask && n.taskStatus === 'pending' && <button onClick={() => onUpdateTaskStatus(n.id, 'done')} className="text-xs font-medium text-success hover:underline">Mark as done</button>}
                                            </div>
                                            <div className="mt-2 flex gap-2">
                                                <input
                                                    type="text"
                                                    placeholder="Reply..."
                                                    value={replyMessages[n.id] || ''}
                                                    onChange={(e) => handleReplyChange(n.id, e.target.value)}
                                                    className="flex-grow rounded-md p-1.5 text-sm"
                                                />
                                                <button onClick={() => handleSendReply(n.id)} className="px-3 py-1.5 text-xs btn-primary">Send</button>
                                            </div>
                                        </div>
                                    ))
                                ) : (
                                    <p className="p-8 text-center text-sm text-text-secondary">You have no new notifications.</p>
                                )}
                            </div>
                        </div>
                    )}
                </div>
              )}
               <div className="relative" ref={profileRef}>
                  <button onClick={() => setIsProfileOpen(prev => !prev)} className="flex items-center gap-2 rounded-md py-1 pl-1 pr-1 hover:bg-[var(--color-bg-tertiary)]">
                     <Avatar name={currentUser.name} size="sm"/>
                     <div className="hidden sm:block text-left pr-2">
                        <p className="font-semibold text-sm text-text-primary leading-tight">{currentUser.name}</p>
                        <p className="text-xs text-text-secondary leading-tight">{currentUser.role}</p>
                     </div>
                  </button>
                  {isProfileOpen && (
                     <div className="absolute right-0 mt-3 w-64 panel z-50 overflow-hidden">
                        <div className="p-4 text-center border-b border-[var(--color-border)]">
                           <p className="font-mono text-lg font-medium text-text-primary">{currentTime.toLocaleTimeString()}</p>
                           <p className="text-xs text-text-secondary">{currentTime.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                        </div>
                        <div className="p-2">
                           <button onClick={onLogout} className="w-full text-left flex items-center gap-3 px-3 py-2 text-sm text-text-primary rounded-md hover:bg-[var(--color-bg-tertiary)]">
                              {ICONS.logout('w-5 h-5 text-text-secondary')} Log out
                           </button>
                        </div>
                     </div>
                  )}
               </div>
            </div>
        </header>
    )
}


const Layout: React.FC<LayoutProps> = ({ children, currentUser, onLogout, navItems, activeView, setActiveView, onHomeClick, helpRequests, onRequestHelp, onResolveHelpRequest, onGlobalSearch, theme, setTheme, notifications, onMarkNotificationAsRead, onUpdateTaskStatus, onReplyToNotification, isLive, onCheckOut, totalCasesCount, onExportBackup, hideSidebar }) => {
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [helpQuery, setHelpQuery] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    return localStorage.getItem('rv_sidebar_collapsed') === 'true';
  });
  const [lang, setLang] = useState<'en' | 'ar'>(() => {
    return (localStorage.getItem('rv_lang') as 'en' | 'ar') || 'en';
  });

  useEffect(() => {
    const dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dir = dir;
    document.documentElement.lang = lang;
    if (lang === 'ar') {
      document.documentElement.classList.add('rtl');
    } else {
      document.documentElement.classList.remove('rtl');
    }
    localStorage.setItem('rv_lang', lang);
  }, [lang]);

  const closeHelpModal = useCallback(() => setIsHelpModalOpen(false), []);
  const helpDialogRef = useDialogFocus<HTMLDivElement>({ isOpen: isHelpModalOpen, onClose: closeHelpModal });

  const handleToggleLang = () => {
    setLang(prev => prev === 'en' ? 'ar' : 'en');
  };

  const handleToggleSidebar = () => {
    setIsSidebarOpen(prev => !prev);
    setIsSidebarCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('rv_sidebar_collapsed', String(next));
      return next;
    });
  };

  const handleHelpSubmit = () => {
    if (helpQuery.trim()) {
        onRequestHelp(helpQuery.trim());
        setHelpQuery('');
        setIsHelpModalOpen(false);
    }
  }

  return (
    <>
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[9999] focus:px-4 focus:py-2 focus:rounded focus:bg-[var(--color-accent)] focus:text-sm focus:font-semibold focus:text-[var(--color-on-accent)]"
    >
      Skip to main content
    </a>
    <div className="flex h-[100dvh] bg-background text-text-primary">
       <div 
            className={`fixed inset-0 bg-[var(--color-scrim)] z-30 lg:hidden transition-opacity duration-300 ease-in-out ${isSidebarOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
            onClick={() => setIsSidebarOpen(false)}
            aria-hidden="true"
        />
      <aside aria-label="Primary navigation" className={`fixed inset-y-0 left-0 z-40 bg-[var(--color-sidebar-bg)] flex-shrink-0 flex flex-col transform transition-all duration-200 ease-out ${hideSidebar ? '!hidden' : ''} ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'} lg:relative lg:translate-x-0 ${isSidebarCollapsed ? 'lg:w-0 lg:overflow-hidden' : 'w-64'}`}>
        <Sidebar
          navItems={navItems}
          activeView={activeView}
          setActiveView={setActiveView}
          onHomeClick={onHomeClick}
          currentUser={currentUser}
          onRequestHelp={() => setIsHelpModalOpen(true)}
          totalCasesCount={totalCasesCount}
          onClose={() => setIsSidebarOpen(false)}
        />
      </aside>
       <div className="flex-1 flex flex-col overflow-hidden min-w-0">
            <Header
                currentUser={currentUser}
                onLogout={onLogout}
                onGlobalSearch={onGlobalSearch}
                theme={theme}
                setTheme={setTheme}
                onToggleSidebar={handleToggleSidebar}
                notifications={notifications}
                helpRequests={helpRequests}
                onResolveHelpRequest={onResolveHelpRequest}
                onMarkNotificationAsRead={onMarkNotificationAsRead}
                onUpdateTaskStatus={onUpdateTaskStatus}
                onReplyToNotification={onReplyToNotification}
                isLive={isLive}
                onCheckOut={onCheckOut}
                onExportBackup={onExportBackup}
                lang={lang}
                onToggleLang={handleToggleLang}
            />
            <main id="main-content" tabIndex={-1} className="rv-main flex-1 overflow-y-auto px-4 pt-4 sm:px-6">
                {children}
            </main>
       </div>
    </div>

    {isHelpModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-scrim)] p-4" onClick={() => setIsHelpModalOpen(false)}>
            <div ref={helpDialogRef} role="dialog" aria-modal="true" aria-labelledby="help-modal-title" className="panel w-full max-w-lg overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="flex justify-between items-center p-4 border-b border-[var(--color-border)]">
                    <h2 id="help-modal-title" className="text-[17px] font-semibold text-text-primary">Request assistance</h2>
                    <button onClick={() => setIsHelpModalOpen(false)} aria-label="Close help dialog" className="grid h-8 w-8 place-items-center rounded-md text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary">
                        {ICONS.close('h-5 w-5')}
                    </button>
                </div>
                <div className="p-6 space-y-4 bg-[var(--color-bg-secondary)]">
                    <div>
                        <label htmlFor="help-query" className="mb-2 block text-sm font-medium text-text-secondary">Describe the issue</label>
                        <textarea 
                            id="help-query"
                            value={helpQuery} 
                            onChange={e => setHelpQuery(e.target.value)} 
                            placeholder="Example: I'm unable to find case MA12345..." 
                            rows={4} 
                            className="mt-1 block w-full p-3 sm:text-sm" 
                            required>
                        </textarea>
                    </div>
                </div>
                 <div className="flex justify-end p-4 border-t border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
                    <button type="button" onClick={() => setIsHelpModalOpen(false)} className="px-4 py-2 text-sm font-medium btn-secondary mr-3">
                        Cancel
                    </button>
                    <button onClick={handleHelpSubmit} className="btn-primary px-4 py-2 text-sm">
                        Send request
                    </button>
                </div>
            </div>
        </div>
    )}
    </>
  );
};

export default Layout;
