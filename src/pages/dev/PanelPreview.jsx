// Vista previa SOLO para desarrollo (npm run dev): el panel lateral del portal con un negocio de mentira.
// /dev/panel muestra el sidebar de compu (abierto/achicado con el botón), y en celular o tablet la barra de abajo y el menú.
import React, { useEffect, useState } from 'react';
import BusinessPortalSidebar from '../../components/business/BusinessPortalSidebar';
import BusinessPortalBottomNav from '../../components/business/BusinessPortalBottomNav';
import '../../styles/portalMobile.css';

const fakeBusiness = {
    id: 'dev-preview',
    name: 'Drive Padel Club',
    slug: 'drive-padel-club',
    category: 'padel',
    created_at: '2026-10-27T12:00:00Z',
    subscription: { status: 'trial', trial_ends_at: '2026-11-26T12:00:00Z' }
};

export default function PanelPreview() {
    const [width, setWidth] = useState(window.innerWidth);
    const [viewMode, setViewMode] = useState('calendar');
    const [open, setOpen] = useState(window.innerWidth > 1024);
    const [theme, setTheme] = useState(document.documentElement.getAttribute('data-theme') || 'light');

    useEffect(() => {
        const onResize = () => setWidth(window.innerWidth);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    const isMobile = width <= 1024;
    const isPhone = width <= 768;
    const toggleTheme = () => {
        const next = theme === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        setTheme(next);
    };

    return (
        <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-main)', fontFamily: 'inherit' }}>
            {isMobile && (
                <div style={{ position: 'fixed', top: 0, left: 0, right: 0, height: 60, display: 'flex', alignItems: 'center', padding: '0 16px', background: 'var(--bg-card)', borderBottom: '1px solid var(--border)', zIndex: 100, fontWeight: 800, color: 'var(--text-primary)' }}>
                    Drive Padel Club
                </div>
            )}
            <BusinessPortalSidebar
                viewMode={viewMode}
                setViewMode={setViewMode}
                isMobile={isMobile}
                isPhone={isPhone}
                isVisible={open}
                onToggleSidebar={setOpen}
                toggleTheme={toggleTheme}
                theme={theme}
                currentBusiness={fakeBusiness}
                pendingCount={3}
                showOrders
                unseenOrdersCount={2}
                onCreateBooking={() => {}}
                onShareAgenda={!isMobile ? () => {} : null}
                onLogout={() => {}}
            />
            {isMobile && (
                <BusinessPortalBottomNav
                    viewMode={viewMode}
                    setViewMode={setViewMode}
                    isSport
                    pendingCount={3}
                    unseenOrdersCount={2}
                    isMenuOpen={open}
                    onToggleMenu={setOpen}
                />
            )}
            <main style={{ flex: 1, padding: isMobile ? '76px 16px 110px' : '24px 40px', color: 'var(--text-primary)' }}>
                <h2 style={{ marginTop: 0 }}>Sección: {viewMode}</h2>
                {Array.from({ length: 14 }, (_, i) => (
                    <div key={i} style={{ height: 64, borderRadius: 14, background: 'var(--bg-card)', border: '1px solid var(--border)', marginBottom: 10 }} />
                ))}
            </main>
        </div>
    );
}
