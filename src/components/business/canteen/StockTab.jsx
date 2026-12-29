import React, { useMemo, useState } from 'react';
import { Archive, Minus, PackagePlus, Pencil, Plus, RotateCcw, Search } from 'lucide-react';
import sportCanteenService from '../../../services/sportCanteenService';
import { Button, EmptyState, ProductThumb } from './CashUi';
import { categoriesInUse, getCashProfile } from './cashProfiles';
import { ProductModal, RestockModal } from './CashModals';
import { formatMoney, stockStatus } from './cashFormat';

export default function StockTab({ business, products, onProductsChange, showToast }) {
    const [search, setSearch] = useState('');
    const [category, setCategory] = useState('Todos');
    const [showInactive, setShowInactive] = useState(false);
    const [editing, setEditing] = useState(null); // product | {} for new
    const [restocking, setRestocking] = useState(null);
    const [busyId, setBusyId] = useState(null);
    const [seeding, setSeeding] = useState(false);
    const [onlyRestock, setOnlyRestock] = useState(false);

    const profile = getCashProfile(business);
    const activeCount = products.filter(p => p.is_active).length;
    const inactiveCount = products.length - activeCount;
    const categories = useMemo(() => ['Todos', ...categoriesInUse(profile, products)], [profile, products]);
    const needsRestock = (p) => p.is_active && ['red', 'amber'].includes(stockStatus(p).tone);
    const outCount = products.filter(p => needsRestock(p) && stockStatus(p).tone === 'red').length;
    const lowCount = products.filter(p => needsRestock(p) && stockStatus(p).tone === 'amber').length;

    const visible = useMemo(() => {
        const q = search.trim().toLowerCase();
        return products.filter(p =>
            (showInactive ? !p.is_active : p.is_active) &&
            (!onlyRestock || needsRestock(p)) &&
            (category === 'Todos' || p.category === category) &&
            (!q || p.name.toLowerCase().includes(q))
        );
    }, [products, search, category, showInactive, onlyRestock]);

    const upsert = (saved) => {
        onProductsChange(prev => {
            const exists = prev.some(p => p.id === saved.id);
            return exists ? prev.map(p => (p.id === saved.id ? saved : p)) : [...prev, saved];
        });
    };

    const handleSeed = async () => {
        if (seeding) return;
        setSeeding(true);
        try {
            const rows = await sportCanteenService.seedSuggestedProducts(business.id, profile.suggested);
            onProductsChange(prev => [...prev, ...rows]);
            showToast?.(`Cargamos ${rows.length} artículos con stock 0. Ajustá precios y reponé lo que tengas.`, 'success');
        } catch (err) {
            showToast?.(err.message, 'error');
        } finally {
            setSeeding(false);
        }
    };

    const handleQuickAdjust = async (product, delta) => {
        if (busyId) return;
        setBusyId(product.id);
        try {
            upsert(await sportCanteenService.adjustStock(product.id, delta));
        } catch (err) {
            showToast?.(err.message, 'error');
        } finally {
            setBusyId(null);
        }
    };

    const handleRemove = async (product) => {
        if (busyId) return;
        if (!window.confirm(`¿Dar de baja "${product.name}"? Deja de aparecer para vender.`)) return;
        setBusyId(product.id);
        try {
            const result = await sportCanteenService.removeProduct(product);
            if (result === 'deleted') {
                onProductsChange(prev => prev.filter(p => p.id !== product.id));
                showToast?.('Artículo eliminado', 'success');
            } else {
                upsert({ ...product, is_active: false });
                showToast?.('Artículo dado de baja (tiene ventas, queda en el historial)', 'success');
            }
        } catch (err) {
            showToast?.(err.message, 'error');
        } finally {
            setBusyId(null);
        }
    };

    const handleReactivate = async (product) => {
        if (busyId) return;
        setBusyId(product.id);
        try {
            upsert(await sportCanteenService.setProductActive(product.id, true));
            showToast?.('Artículo reactivado', 'success');
        } catch (err) {
            showToast?.(err.message, 'error');
        } finally {
            setBusyId(null);
        }
    };

    const modals = (
        <>
            {editing && (
                <ProductModal
                    business={business}
                    product={editing}
                    onClose={() => setEditing(null)}
                    onSaved={(saved) => { upsert(saved); setEditing(null); }}
                    showToast={showToast}
                />
            )}
            {restocking && (
                <RestockModal
                    product={restocking}
                    onClose={() => setRestocking(null)}
                    onSaved={(saved) => { upsert(saved); setRestocking(null); }}
                    showToast={showToast}
                />
            )}
        </>
    );

    if (products.length === 0) {
        return (
            <div className="cc-card" style={{ maxWidth: '560px', padding: 0 }}>
                <EmptyState
                    title="Todavía no cargaste artículos"
                    text={profile.emptyText}
                >
                    {profile.suggested.length > 0 && <Button variant="primary" loading={seeding} onClick={handleSeed}>Cargar lista sugerida</Button>}
                    <Button variant={profile.suggested.length > 0 ? 'default' : 'primary'} icon={Plus} onClick={() => setEditing({})} disabled={seeding}>Nuevo artículo</Button>
                </EmptyState>
                {modals}
            </div>
        );
    }

    return (
        <>
            <div className="cc-toolbar">
                <div className="cc-search">
                    <Search size={16} />
                    <input className="cc-input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar artículo" />
                </div>
                <Button variant="primary" icon={Plus} onClick={() => setEditing({})}>Nuevo artículo</Button>
            </div>

            {(outCount > 0 || lowCount > 0) && !showInactive && (
                <button type="button" className={`cc-restock-banner${onlyRestock ? ' is-active' : ''}`} onClick={() => setOnlyRestock(v => !v)}>
                    <PackagePlus size={18} aria-hidden="true" />
                    <span>
                        {[outCount > 0 && `${outCount} sin stock`, lowCount > 0 && `${lowCount} con stock bajo`].filter(Boolean).join(' · ')}
                    </span>
                    <span className="cc-restock-banner-cta">{onlyRestock ? 'Ver todos' : 'Ver para reponer'}</span>
                </button>
            )}

            <div className="cc-card cc-card--flush">
                <div className="cc-section-head">
                    <div className="cc-chips">
                        {categories.map(c => (
                            <button key={c} type="button" className={`cc-chip${category === c ? ' is-active' : ''}`} onClick={() => setCategory(c)}>
                                {c}
                            </button>
                        ))}
                    </div>
                    {inactiveCount > 0 && (
                        <Button variant="link" onClick={() => { setShowInactive(v => !v); setOnlyRestock(false); }}>
                            {showInactive ? `Ver activos (${activeCount})` : `Dados de baja (${inactiveCount})`}
                        </Button>
                    )}
                </div>

                {visible.length === 0 ? (
                    <div className="cc-muted" style={{ padding: '28px 20px', fontSize: '14px' }}>No hay artículos que coincidan.</div>
                ) : (
                    <ul className="cc-items">
                        {visible.map(p => {
                            const status = stockStatus(p);
                            const busy = busyId === p.id;
                            const tone = status.tone === 'red' ? 'is-out' : status.tone === 'amber' ? 'is-low' : '';
                            return (
                                <li key={p.id} className={`cc-item${p.is_active ? '' : ' is-inactive'}`}>
                                    <button type="button" className="cc-item-main" onClick={() => setEditing(p)} aria-label={`Editar ${p.name}`}>
                                        <ProductThumb product={p} />
                                        <span className="cc-item-text">
                                            <span className="cc-item-name">{p.name}</span>
                                            <span className="cc-item-cat">{p.category}</span>
                                        </span>
                                    </button>

                                    <span className="cc-item-price">{formatMoney(p.sale_price)}</span>

                                    <div className="cc-item-stock">
                                        {!p.track_stock ? (
                                            <span className="cc-item-nostock">No lleva stock</span>
                                        ) : p.is_active ? (
                                            <div className={`cc-qty ${tone}`}>
                                                <button type="button" onClick={() => handleQuickAdjust(p, -1)} disabled={busy || p.current_stock <= 0} aria-label={`Restar 1 a ${p.name}`}>
                                                    <Minus size={14} strokeWidth={2.5} />
                                                </button>
                                                <span className="cc-qty-value" title={status.label}>
                                                    {p.current_stock}
                                                    <small>{status.tone === 'red' ? 'sin stock' : status.tone === 'amber' ? 'bajo' : 'u.'}</small>
                                                </span>
                                                <button type="button" onClick={() => handleQuickAdjust(p, 1)} disabled={busy} aria-label={`Sumar 1 a ${p.name}`}>
                                                    <Plus size={14} strokeWidth={2.5} />
                                                </button>
                                            </div>
                                        ) : (
                                            <span className="cc-item-nostock">{p.current_stock} u.</span>
                                        )}
                                    </div>

                                    <div className="cc-item-actions">
                                        {p.is_active ? (
                                            <>
                                                {p.track_stock && (
                                                    <Button size="sm" icon={PackagePlus} onClick={() => setRestocking(p)} disabled={busy}>Reponer</Button>
                                                )}
                                                <Button size="sm" variant="ghost" className="cc-btn--icon cc-hide-mobile" onClick={() => setEditing(p)} aria-label={`Editar ${p.name}`} title="Editar">
                                                    <Pencil size={16} />
                                                </Button>
                                                <Button size="sm" variant="ghost" className="cc-btn--icon" onClick={() => handleRemove(p)} disabled={busy} aria-label={`Dar de baja ${p.name}`} title="Dar de baja">
                                                    <Archive size={16} />
                                                </Button>
                                            </>
                                        ) : (
                                            <Button size="sm" icon={RotateCcw} onClick={() => handleReactivate(p)} disabled={busy}>Reactivar</Button>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {modals}
        </>
    );
}
