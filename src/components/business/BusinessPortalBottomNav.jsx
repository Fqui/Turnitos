import React from 'react';
import { CalendarDays, ClipboardList, Users, Settings, LayoutGrid, Wallet } from 'lucide-react';

// Alto de la barra flotante más su margen, sin contar la zona segura del iPhone; el contenido deja este espacio abajo
export const BOTTOM_NAV_HEIGHT = 76;

// Barra flotante abajo en celular y tablet con las secciones más usadas; "Más" abre el menú completo
const BusinessPortalBottomNav = ({
    viewMode,
    setViewMode,
    isSport,
    pendingCount = 0,
    isMenuOpen,
    onToggleMenu,
    unseenOrdersCount = 0
}) => {
    // SVG icons, green pill on the active tab and a red badge on Reservas (phone and tablet)
    const phoneItems = [
            { id: 'calendar', Icon: CalendarDays, label: 'Calendario' },
            { id: 'list', Icon: ClipboardList, label: 'Reservas', badge: pendingCount > 0 ? pendingCount : null },
            isSport ? { id: 'caja', Icon: Wallet, label: 'Caja' } : { id: 'customers', Icon: Users, label: 'Clientes' },
            { id: 'settings', Icon: Settings, label: 'Ajustes' },
            // New store orders live in "Más" on the phone
            { id: 'more', Icon: LayoutGrid, label: 'Más', badge: unseenOrdersCount > 0 ? unseenOrdersCount : null }
        ];
    const inBar = phoneItems.some(item => item.id === viewMode);
        return (
            <nav aria-label="Secciones del panel" className="pm-nav">
                {phoneItems.map(({ id, Icon, label, badge }) => {
                    const isMore = id === 'more';
                    const isActive = isMore ? (isMenuOpen || !inBar) : (!isMenuOpen && viewMode === id);
                    return (
                        <button
                            key={id}
                            type="button"
                            className={`pm-tab${isActive ? ' is-active' : ''}`}
                            aria-current={isActive && !isMore ? 'page' : undefined}
                            aria-expanded={isMore ? !!isMenuOpen : undefined}
                            aria-label={badge ? `${label} (${badge} ${isMore ? 'pedidos nuevos' : 'esperan confirmación'})` : label}
                            onClick={() => {
                                if (isMore) {
                                    onToggleMenu(!isMenuOpen);
                                    return;
                                }
                                setViewMode(id);
                                if (isMenuOpen) onToggleMenu(false);
                            }}
                        >
                            <span className="pm-tab-pill"><Icon size={22} strokeWidth={2} aria-hidden="true" /></span>
                            {label}
                            {badge && <span className="pm-tab-badge pm-tnum" aria-hidden="true">{badge > 99 ? '99+' : badge}</span>}
                        </button>
                    );
                })}
            </nav>
        );
};

export default BusinessPortalBottomNav;
