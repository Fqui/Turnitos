import React from 'react';
import {
    Copy, Wallet, BarChart3, CreditCard, Users, Moon, Sun, HelpCircle, LogOut,
    ChevronRight, Bell, BellOff, Smartphone, ShoppingBag, AlertTriangle
} from 'lucide-react';
import FramedImage from '../../../common/FramedImage';
import ShareButton from '../../../common/ShareButton';
import { buildBusinessShareUrl, copyText } from '../../../../utils/share';
import { getBillingInfo } from '../../../../utils/billingUtils';
import { hasCashRegister } from '../../canteen/cashProfiles';

const SUPPORT_WHATSAPP = '5493805002706';

function Row({ icon: Icon, title, subtitle, value, onClick, href, danger, chevron = true }) {
    const content = (
        <>
            <span className="pm-item-ic">{Icon && <Icon size={20} aria-hidden="true" />}</span>
            <span className="pm-item-tx">
                <b>{title}</b>
                {subtitle && <span>{subtitle}</span>}
            </span>
            {value && <span className="pm-item-val">{value}</span>}
            {chevron && <ChevronRight size={18} className="pm-item-chev" aria-hidden="true" />}
        </>
    );
    const className = `pm-item${danger ? ' is-danger' : ''}`;
    if (href) {
        return <a className={className} href={href} target="_blank" rel="noopener noreferrer">{content}</a>;
    }
    return <button type="button" className={className} onClick={onClick}>{content}</button>;
}

// Menú "Más" en celular: tarjeta con el link, aviso del plan si hace falta, accesos en tarjetas y ajustes del celular
export default function PhoneMoreMenu({
    business,
    isSport,
    theme,
    toggleTheme,
    onNavigate,
    onLogout,
    showToast,
    notifGranted,
    onToggleNotifications,
    canInstall,
    onInstall,
    showOrders = false,
    unseenOrdersCount = 0
}) {
    const slug = business?.slug;
    const url = buildBusinessShareUrl(slug);
    const billing = getBillingInfo(business, business?.subscription || (Array.isArray(business?.subscriptions) ? business.subscriptions[0] : null));

    let planText = billing.label;
    if (billing.status === 'trial' && billing.daysToDue !== null) {
        planText = billing.daysToDue >= 0
            ? `Prueba gratis · ${billing.daysToDue === 1 ? 'queda 1 día' : `quedan ${billing.daysToDue} días`}`
            : 'Prueba gratis terminada';
    }
    const planWarn = ['due_soon', 'grace', 'overdue', 'trial_expired'].includes(billing.status) ||
        (billing.status === 'trial' && billing.daysToDue !== null && billing.daysToDue <= 3);

    const tiles = [
        ...(showOrders ? [{
            id: 'orders', Icon: ShoppingBag, tone: 'pm-tone-red', title: 'Pedidos',
            subtitle: unseenOrdersCount > 0 ? `${unseenOrdersCount} nuevo${unseenOrdersCount === 1 ? '' : 's'}` : 'De tu tienda online',
            badge: unseenOrdersCount > 0 ? unseenOrdersCount : null
        }] : []),
        // Sports have Caja in the bottom bar, the rest of the kinds (except rentals) find it here
        ...(hasCashRegister(business) && !isSport ? [
            { id: 'caja', Icon: Wallet, tone: 'pm-tone-green', title: 'Caja', subtitle: 'Ingresos y gastos' }
        ] : []),
        ...(isSport ? [
            { id: 'customers', Icon: Users, tone: 'pm-tone-blue', title: 'Clientes', subtitle: 'Tu agenda de clientes' }
        ] : []),
        { id: 'analytics', Icon: BarChart3, tone: 'pm-tone-amber', title: 'Estadísticas', subtitle: 'Horarios más pedidos' },
        { id: 'subscription', Icon: CreditCard, tone: 'pm-tone-violet', title: 'Mi plan', subtitle: planWarn ? planText : 'Pagos y comisiones', warn: planWarn }
    ];
    const logo = business?.logo || business?.image;

    return (
        <div className="pm-stack">
            <div className="pm-hero">
                <div className="pm-hero-id">
                    <div className="pm-hero-logo" aria-hidden="true">
                        {logo ? <FramedImage src={logo} alt="" /> : <span>{business?.name ? business.name.charAt(0).toUpperCase() : 'T'}</span>}
                    </div>
                    <div className="pm-hero-tx">
                        <b>{business?.name || 'Tu negocio'}</b>
                        <span>{url ? 'Tu link para compartir' : planText}</span>
                    </div>
                </div>
                {url && (
                    <>
                        <span className="pm-link-url"><em>{slug}</em>.turnitoslr.com</span>
                        <div className="pm-link-acts">
                            <button
                                type="button"
                                onClick={async () => {
                                    const ok = await copyText(url);
                                    showToast(ok ? 'Link copiado' : 'No se pudo copiar el link', ok ? 'success' : 'error');
                                }}
                            >
                                <Copy size={18} aria-hidden="true" /> Copiar
                            </button>
                            <div className="pm-link-share">
                                <ShareButton
                                    url={url}
                                    title={business?.name}
                                    text={`Reservá en ${business?.name || 'mi negocio'}`}
                                    image={logo}
                                    label="Compartir"
                                />
                            </div>
                        </div>
                    </>
                )}
            </div>

            {planWarn && (
                <button type="button" className="pm-plan-alert" onClick={() => onNavigate('subscription')}>
                    <AlertTriangle size={20} aria-hidden="true" />
                    <span className="pm-plan-alert-tx">
                        <b>{planText}</b>
                        <span>Mirá tu plan para seguir recibiendo reservas</span>
                    </span>
                    <span className="pm-plan-alert-go">Ver plan <ChevronRight size={16} aria-hidden="true" /></span>
                </button>
            )}

            <div className="pm-tiles">
                {tiles.map(({ id, Icon, tone, title, subtitle, badge, warn }) => (
                    <button key={id} type="button" className="pm-tile" onClick={() => onNavigate(id)}>
                        <span className={`pm-tile-ic ${tone}`}><Icon size={19} aria-hidden="true" /></span>
                        <span className="pm-tile-tx">
                            <b>{title}</b>
                            <span className={warn ? 'is-warn' : undefined}>{subtitle}</span>
                        </span>
                        {badge && <span className="pm-tile-badge pm-tnum" aria-hidden="true">{badge > 99 ? '99+' : badge}</span>}
                    </button>
                ))}
            </div>

            <section className="pm-set-group">
                <h3 className="pm-sec-label">Este celular</h3>
                <div className="pm-group">
                    <button
                        type="button"
                        className="pm-item"
                        role="switch"
                        aria-checked={!!notifGranted}
                        onClick={onToggleNotifications}
                    >
                        <span className="pm-item-ic">{notifGranted ? <Bell size={20} aria-hidden="true" /> : <BellOff size={20} aria-hidden="true" />}</span>
                        <span className="pm-item-tx">
                            <b>Avisos de reservas</b>
                            <span>{notifGranted ? 'Te llega cada reserva nueva' : 'Apagados en este celular'}</span>
                        </span>
                        <span className={`pm-switch${notifGranted ? ' is-on' : ''}`} aria-hidden="true" />
                    </button>
                    <div className="pm-item is-static">
                        <span className="pm-item-ic">{theme === 'dark' ? <Moon size={20} aria-hidden="true" /> : <Sun size={20} aria-hidden="true" />}</span>
                        <span className="pm-item-tx">
                            <b>Tema</b>
                            <span>{theme === 'dark' ? 'Oscuro' : 'Claro'}</span>
                        </span>
                        <span className="pm-seg" role="group" aria-label="Tema">
                            <button type="button" aria-pressed={theme !== 'dark'} aria-label="Claro" onClick={() => theme === 'dark' && toggleTheme()}>
                                <Sun size={16} aria-hidden="true" />
                            </button>
                            <button type="button" aria-pressed={theme === 'dark'} aria-label="Oscuro" onClick={() => theme !== 'dark' && toggleTheme()}>
                                <Moon size={16} aria-hidden="true" />
                            </button>
                        </span>
                    </div>
                    {canInstall && (
                        <Row icon={Smartphone} title="Instalar la app" subtitle="Abrí el panel desde tu pantalla de inicio" onClick={onInstall} />
                    )}
                </div>
            </section>

            <div className="pm-group">
                <Row
                    icon={HelpCircle}
                    title="Ayuda por WhatsApp"
                    subtitle="380 500-2706"
                    href={`https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(`Hola! Necesito ayuda con el panel de ${business?.name || 'mi negocio'}`)}`}
                />
            </div>

            <button type="button" className="pm-logout" onClick={onLogout}>
                <LogOut size={18} aria-hidden="true" /> Cerrar sesión
            </button>
        </div>
    );
}
