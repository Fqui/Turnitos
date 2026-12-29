import React, { useState, useEffect } from 'react';
import { useNotification } from '../../contexts/NotificationContext';
import usePushAlerts, { PUSH_HELP } from '../../hooks/usePushAlerts';
import { isSportBusiness } from '../../utils/businessUtils';
import { hasCashRegister } from './canteen/cashProfiles';
import PhoneMoreMenu from './portal/mobile/PhoneMoreMenu';
import FramedImage from '../common/FramedImage';
import { getBillingInfo } from '../../utils/billingUtils';
import {
    CalendarCheck, CalendarDays, ClipboardList, ShoppingBag, Wallet, Users, BarChart3, CreditCard,
    SlidersHorizontal, Plus, Sun, Moon, Bell, BellOff, Smartphone, LogOut, ChevronLeft, ChevronRight, X
} from 'lucide-react';
import '../../styles/portalSidebar.css';

const BusinessPortalSidebar = ({
    isVisible,
    isMobile,
    isPhone = false,
    currentBusiness,
    viewMode,
    setViewMode,
    onToggleSidebar,
    theme,
    toggleTheme,
    onLogout,
    onCreateBooking,
    onShareAgenda,
    pendingCount = 0,
    showOrders = false,
    unseenOrdersCount = 0
}) => {
    const { showToast, showAlert, showConfirm } = useNotification();
    const [deferredPrompt, setDeferredPrompt] = useState(null);
    const [isPwaInstalled, setIsPwaInstalled] = useState(false);
    const push = usePushAlerts(currentBusiness?.id);
    const notifGranted = push.status === 'on';

    useEffect(() => {
        const isStandalone = typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone);
        if (isStandalone) {
            setIsPwaInstalled(true);
        }

        const handlePrompt = (e) => {
            e.preventDefault();
            setDeferredPrompt(e);
        };

        const handleInstalled = () => {
            setIsPwaInstalled(true);
            setDeferredPrompt(null);
        };

        window.addEventListener('beforeinstallprompt', handlePrompt);
        window.addEventListener('appinstalled', handleInstalled);

        return () => {
            window.removeEventListener('beforeinstallprompt', handlePrompt);
            window.removeEventListener('appinstalled', handleInstalled);
        };
    }, []);

    // Tablet drawer: Escape closes it
    useEffect(() => {
        if (!isMobile || isPhone || !isVisible) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') onToggleSidebar(false); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isMobile, isPhone, isVisible, onToggleSidebar]);

    const handleInstallPwa = async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            if (outcome === 'accepted') {
                setIsPwaInstalled(true);
                showToast('¡App instalada con éxito!', 'success');
            }
            setDeferredPrompt(null);
        } else {
            const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
            if (isIOS) {
                showAlert('Instalar en iPhone / iPad', '1. Tocá el botón Compartir (el ícono de la flechita 📤 en Safari)\n2. Elegí "Agregar a inicio"', 'info', 'Entendido');
            } else {
                showAlert('Instalar Aplicación', '1. Tocá los 3 puntos en la esquina de tu navegador\n2. Elegí "Instalar aplicación" o "Agregar a la pantalla principal"', 'info', 'Entendido');
            }
        }
    };

    const handleToggleNotifications = async () => {
        try {
            if (push.busy || push.status === 'loading') return;

            if (PUSH_HELP[push.status]) {
                const help = PUSH_HELP[push.status];
                showAlert(help.title, help.message, 'info', 'Entendido');
                return;
            }

            if (push.status === 'on') {
                const off = await showConfirm('Avisos de reservas', 'Este dispositivo recibe un aviso con cada reserva nueva. ¿Querés dejar de recibirlos acá?', 'Desactivar', 'Seguir recibiendo');
                if (off) {
                    await push.disable();
                    showToast('Avisos desactivados en este dispositivo', 'info');
                }
                return;
            }

            const result = await push.enable();
            if (result.success) {
                showToast('🔔 Listo: te avisamos de cada reserva nueva', 'success');
            } else if (result.error === 'denied') {
                showAlert(PUSH_HELP.denied.title, PUSH_HELP.denied.message, 'info', 'Entendido');
            } else {
                showToast(`No se pudieron activar los avisos: ${result.error}`, 'error');
            }
        } catch (e) {
            console.error(e);
            showToast('Error al configurar notificaciones', 'error');
        }
    };

    const handleNavigation = (mode) => {
        setViewMode(mode);
        if (isMobile) {
            onToggleSidebar(false);
        }
    };

    const isSport = isSportBusiness(currentBusiness);

    // Phone: the "Más" menu is its own screen (link, sections in rows), not the sidebar
    if (isPhone) {
        if (!isVisible) return null;
        return (
            <div className="pm-more-panel" role="dialog" aria-label="Más opciones">
                <PhoneMoreMenu
                    business={currentBusiness}
                    showOrders={showOrders}
                    unseenOrdersCount={unseenOrdersCount}
                    isSport={isSport}
                    theme={theme}
                    toggleTheme={toggleTheme}
                    onNavigate={handleNavigation}
                    onLogout={onLogout}
                    showToast={showToast}
                    notifGranted={notifGranted}
                    onToggleNotifications={handleToggleNotifications}
                    canInstall={!isPwaInstalled}
                    onInstall={handleInstallPwa}
                />
            </div>
        );
    }

    const billing = getBillingInfo(
        currentBusiness,
        currentBusiness?.subscription || (Array.isArray(currentBusiness?.subscriptions) ? currentBusiness.subscriptions[0] : null)
    );
    let planText = billing.label;
    if (billing.status === 'trial' && billing.daysToDue !== null) {
        planText = billing.daysToDue >= 0
            ? `Prueba · ${billing.daysToDue === 1 ? 'queda 1 día' : `quedan ${billing.daysToDue} días`}`
            : 'Prueba terminada';
    } else if (billing.status === 'trial_expired') {
        planText = 'Prueba terminada';
    }

    const navGroups = [
        {
            title: 'Agenda',
            items: [
                { id: 'calendar', Icon: CalendarDays, label: 'Calendario' },
                { id: 'list', Icon: ClipboardList, label: 'Reservas', badge: pendingCount > 0 ? pendingCount : null, badgeTone: 'warn', badgeHint: 'pendientes' },
                ...(showOrders ? [{ id: 'orders', Icon: ShoppingBag, label: 'Pedidos', badge: unseenOrdersCount > 0 ? unseenOrdersCount : null, badgeTone: 'alert', badgeHint: 'sin ver' }] : [])
            ]
        },
        {
            title: 'Negocio',
            items: [
                ...(hasCashRegister(currentBusiness) ? [{ id: 'caja', Icon: Wallet, label: 'Registro de caja' }] : []),
                { id: 'customers', Icon: Users, label: 'Clientes' },
                { id: 'analytics', Icon: BarChart3, label: 'Estadísticas' }
            ]
        },
        {
            title: 'Cuenta',
            items: [
                { id: 'subscription', Icon: CreditCard, label: 'Suscripción' },
                { id: 'settings', Icon: SlidersHorizontal, label: 'Ajustes' }
            ]
        }
    ];

    // Tablet: the menu is a drawer over the page; desktop: sticky column that can collapse
    const isDrawer = isMobile;
    const collapsed = !isDrawer && !isVisible;
    if (isDrawer && !isVisible) return null;

    const logoSrc = currentBusiness?.logo || currentBusiness?.image;
    const tip = (label) => (collapsed ? label : undefined);
    const badgeText = (n) => (n > 99 ? '99+' : n);

    const sidebar = (
        <aside
            className={`psb${collapsed ? ' is-collapsed' : ''}${isDrawer ? ' is-drawer' : ''}`}
            aria-label="Menú del panel"
            role={isDrawer ? 'dialog' : undefined}
            aria-modal={isDrawer ? 'true' : undefined}
        >
            <div className="psb-head">
                <div className="psb-logo" aria-hidden="true">
                    {logoSrc ? (
                        <FramedImage src={logoSrc} alt="" />
                    ) : (
                        <span>{currentBusiness?.name ? currentBusiness.name.charAt(0).toUpperCase() : 'T'}</span>
                    )}
                </div>
                <div className="psb-biz">
                    <b title={currentBusiness?.name}>{currentBusiness?.name || 'Portal'}</b>
                    <button type="button" className={`psb-plan is-${billing.tone}`} onClick={() => handleNavigation('subscription')}>
                        {planText}
                    </button>
                </div>
                <button
                    type="button"
                    className="psb-ghost"
                    onClick={() => onToggleSidebar(isDrawer ? false : !isVisible)}
                    aria-label={isDrawer ? 'Cerrar menú' : (collapsed ? 'Abrir menú' : 'Achicar menú')}
                    data-tip={tip('Abrir menú')}
                >
                    {isDrawer ? <X size={18} aria-hidden="true" /> : (collapsed ? <ChevronRight size={18} aria-hidden="true" /> : <ChevronLeft size={18} aria-hidden="true" />)}
                </button>
            </div>

            {(onCreateBooking || onShareAgenda) && (
                <div className="psb-acts">
                    {onCreateBooking && (
                        <button
                            type="button"
                            className="psb-cta"
                            onClick={(e) => {
                                if (isDrawer) onToggleSidebar(false);
                                onCreateBooking(e);
                            }}
                            aria-label="Nueva reserva"
                            data-tip={tip('Nueva reserva')}
                        >
                            <Plus size={18} strokeWidth={2.6} aria-hidden="true" />
                            <span>Nueva reserva</span>
                        </button>
                    )}
                    {onShareAgenda && (
                        <button
                            type="button"
                            className="psb-sq"
                            onClick={onShareAgenda}
                            aria-label="Compartir agenda"
                            data-tip="Compartir agenda"
                        >
                            <CalendarCheck size={18} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                    )}
                </div>
            )}

            <nav className="psb-nav" aria-label="Secciones">
                {navGroups.filter(g => g.items.length > 0).map((group, gi) => (
                    <div key={group.title} className="psb-group">
                        {gi > 0 && <div className="psb-sep" aria-hidden="true" />}
                        <div className="psb-group-t">{group.title}</div>
                        {group.items.map(({ id, Icon, label, badge, badgeTone, badgeHint }) => {
                            const isActive = viewMode === id;
                            return (
                                <button
                                    key={id}
                                    type="button"
                                    className={`psb-it${isActive ? ' is-active' : ''}`}
                                    onClick={() => handleNavigation(id)}
                                    aria-label={badge ? `${label} (${badge} ${badgeHint})` : label}
                                    aria-current={isActive ? 'page' : undefined}
                                    data-tip={tip(label)}
                                >
                                    <span className="psb-it-ic"><Icon size={18} strokeWidth={2} aria-hidden="true" /></span>
                                    <span className="psb-it-lb">{label}</span>
                                    {badge && <span className={`psb-badge is-${badgeTone}`} aria-hidden="true">{badgeText(badge)}</span>}
                                </button>
                            );
                        })}
                    </div>
                ))}
            </nav>

            <div className="psb-foot">
                <div className="psb-theme" role="group" aria-label="Tema">
                    <button type="button" aria-pressed={theme !== 'dark'} aria-label="Modo claro" data-tip="Modo claro" onClick={() => theme === 'dark' && toggleTheme()}>
                        <Sun size={16} aria-hidden="true" />
                    </button>
                    <button type="button" aria-pressed={theme === 'dark'} aria-label="Modo oscuro" data-tip="Modo oscuro" onClick={() => theme !== 'dark' && toggleTheme()}>
                        <Moon size={16} aria-hidden="true" />
                    </button>
                </div>
                <span className="psb-spacer" />
                <button
                    type="button"
                    className="psb-ib is-keep"
                    onClick={handleToggleNotifications}
                    aria-label={notifGranted ? 'Avisos de reservas activos' : 'Activar avisos de reservas'}
                    data-tip={notifGranted ? 'Avisos activos' : 'Activar avisos'}
                >
                    {notifGranted ? <Bell size={18} aria-hidden="true" /> : <BellOff size={18} aria-hidden="true" />}
                    {notifGranted && <span className="psb-dot" aria-hidden="true" />}
                </button>
                {!isPwaInstalled && (
                    <button type="button" className="psb-ib" onClick={handleInstallPwa} aria-label="Instalar la app" data-tip="Instalar la app">
                        <Smartphone size={18} aria-hidden="true" />
                    </button>
                )}
                <button type="button" className="psb-ib is-out is-keep" onClick={onLogout} aria-label="Cerrar sesión" data-tip="Cerrar sesión">
                    <LogOut size={18} aria-hidden="true" />
                </button>
            </div>
        </aside>
    );

    if (!isDrawer) return sidebar;
    return (
        <>
            <div className="psb-scrim" onClick={() => onToggleSidebar(false)} aria-hidden="true" />
            {sidebar}
        </>
    );
};

export default BusinessPortalSidebar;
