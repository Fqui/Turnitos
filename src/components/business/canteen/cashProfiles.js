import { isRentalBusiness, isSportBusiness } from '../../../utils/businessUtils';

/**
 * Cash register texts and article templates per business kind.
 * Sports keep their canteen (drinks, balls, paddle rentals); the rest sell resale products
 * (nail polish in a beauty salon, food in a pet shop...). Rentals have no cash register.
 */

const normalize = (value) => String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const PROFILES = {
    sport: {
        expenseConcepts: ['Hielo', 'Limpieza', 'Proveedor', 'Retiro del dueño', 'Mantenimiento'],
        incomeConcepts: ['Clase', 'Torneo', 'Cuota', 'Aporte de cambio'],
        expensePlaceholder: 'Ej. 2 bolsas de hielo',
        incomePlaceholder: 'Ej. Clase particular',
        categories: ['Bebidas', 'Snacks', 'Equipamiento', 'Alquileres', 'Otro'],
        defaultCategory: 'Bebidas',
        emptyText: 'Bebidas, pelotas, grips o alquiler de paletas: lo que vendas en el mostrador o sumes a un turno. Podés empezar con una lista sugerida (con stock en 0) y editarla.',
        namePlaceholder: 'Ej. Agua mineral 500 ml',
        noStockHint: 'Apagalo para alquileres (paletas, pecheras) que no se agotan.',
        suggested: [
            { name: 'Agua mineral 500 ml', category: 'Bebidas', sale_price: 1500, cost_price: 800, track_stock: true, min_stock_alert: 6 },
            { name: 'Bebida isotónica 500 ml', category: 'Bebidas', sale_price: 2500, cost_price: 1600, track_stock: true, min_stock_alert: 6 },
            { name: 'Gaseosa lata 354 ml', category: 'Bebidas', sale_price: 2000, cost_price: 1100, track_stock: true, min_stock_alert: 6 },
            { name: 'Cerveza lata 473 ml', category: 'Bebidas', sale_price: 2800, cost_price: 1700, track_stock: true, min_stock_alert: 6 },
            { name: 'Barra de cereal', category: 'Snacks', sale_price: 1200, cost_price: 600, track_stock: true, min_stock_alert: 4 },
            { name: 'Tubo de pelotas de pádel (x3)', category: 'Equipamiento', sale_price: 12000, cost_price: 8500, track_stock: true, min_stock_alert: 2 },
            { name: 'Cubre grip', category: 'Equipamiento', sale_price: 3000, cost_price: 1500, track_stock: true, min_stock_alert: 4 },
            { name: 'Alquiler de paleta', category: 'Alquileres', sale_price: 4000, cost_price: 0, track_stock: false, min_stock_alert: 0 },
            { name: 'Alquiler de pechera', category: 'Alquileres', sale_price: 1000, cost_price: 0, track_stock: false, min_stock_alert: 0 }
        ]
    },
    beauty: {
        expenseConcepts: ['Insumos', 'Limpieza', 'Proveedor', 'Retiro del dueño', 'Alquiler'],
        incomeConcepts: ['Seña', 'Gift card', 'Curso', 'Aporte de cambio'],
        expensePlaceholder: 'Ej. Algodón y acetona',
        incomePlaceholder: 'Ej. Gift card',
        categories: ['Uñas', 'Cabello', 'Piel', 'Accesorios', 'Otro'],
        defaultCategory: 'Uñas',
        emptyText: 'Esmaltes, cremas, shampoo o accesorios: los productos que revendés a tus clientas y clientes. Podés empezar con una lista sugerida (con stock en 0) y editarla.',
        namePlaceholder: 'Ej. Esmalte semipermanente',
        noStockHint: 'Apagalo para lo que no se agota (un servicio extra, por ejemplo).',
        suggested: [
            { name: 'Esmalte semipermanente', category: 'Uñas', sale_price: 8000, cost_price: 4500, track_stock: true, min_stock_alert: 3 },
            { name: 'Aceite de cutículas', category: 'Uñas', sale_price: 4500, cost_price: 2200, track_stock: true, min_stock_alert: 3 },
            { name: 'Lima de uñas', category: 'Uñas', sale_price: 1500, cost_price: 600, track_stock: true, min_stock_alert: 5 },
            { name: 'Shampoo 400 ml', category: 'Cabello', sale_price: 9000, cost_price: 5000, track_stock: true, min_stock_alert: 3 },
            { name: 'Acondicionador 400 ml', category: 'Cabello', sale_price: 9000, cost_price: 5000, track_stock: true, min_stock_alert: 3 },
            { name: 'Cera para peinar', category: 'Cabello', sale_price: 6000, cost_price: 3000, track_stock: true, min_stock_alert: 3 },
            { name: 'Crema hidratante facial', category: 'Piel', sale_price: 12000, cost_price: 7000, track_stock: true, min_stock_alert: 2 },
            { name: 'Protector solar', category: 'Piel', sale_price: 15000, cost_price: 9000, track_stock: true, min_stock_alert: 2 }
        ]
    },
    health: {
        expenseConcepts: ['Insumos', 'Limpieza', 'Proveedor', 'Retiro del dueño', 'Alquiler'],
        incomeConcepts: ['Consulta', 'Informe', 'Certificado', 'Aporte de cambio'],
        expensePlaceholder: 'Ej. Guantes descartables',
        incomePlaceholder: 'Ej. Consulta sin turno',
        categories: ['Cuidado personal', 'Suplementos', 'Insumos', 'Otro'],
        defaultCategory: 'Cuidado personal',
        emptyText: 'Cremas, suplementos o insumos: los productos que vendés en el consultorio. Podés empezar con una lista sugerida (con stock en 0) y editarla.',
        namePlaceholder: 'Ej. Protector solar',
        noStockHint: 'Apagalo para lo que no se agota (un informe o certificado, por ejemplo).',
        suggested: [
            { name: 'Protector solar', category: 'Cuidado personal', sale_price: 15000, cost_price: 9000, track_stock: true, min_stock_alert: 2 },
            { name: 'Crema hidratante', category: 'Cuidado personal', sale_price: 10000, cost_price: 6000, track_stock: true, min_stock_alert: 2 },
            { name: 'Vitamina C (30 comp.)', category: 'Suplementos', sale_price: 8000, cost_price: 4500, track_stock: true, min_stock_alert: 2 },
            { name: 'Colágeno', category: 'Suplementos', sale_price: 18000, cost_price: 11000, track_stock: true, min_stock_alert: 2 },
            { name: 'Alcohol en gel', category: 'Insumos', sale_price: 3000, cost_price: 1500, track_stock: true, min_stock_alert: 4 },
            { name: 'Banda kinesiológica', category: 'Insumos', sale_price: 7000, cost_price: 3500, track_stock: true, min_stock_alert: 2 }
        ]
    },
    pets: {
        expenseConcepts: ['Insumos', 'Limpieza', 'Proveedor', 'Retiro del dueño', 'Mantenimiento'],
        incomeConcepts: ['Baño sin turno', 'Guardería', 'Aporte de cambio'],
        expensePlaceholder: 'Ej. Shampoo para el baño',
        incomePlaceholder: 'Ej. Baño sin turno',
        categories: ['Alimento', 'Snacks', 'Higiene', 'Accesorios', 'Otro'],
        defaultCategory: 'Alimento',
        emptyText: 'Alimento, snacks, pipetas o accesorios: lo que vendés en el mostrador o sumás a un turno. Podés empezar con una lista sugerida (con stock en 0) y editarla.',
        namePlaceholder: 'Ej. Alimento balanceado 3 kg',
        noStockHint: 'Apagalo para lo que no se agota (un servicio extra, por ejemplo).',
        suggested: [
            { name: 'Alimento balanceado 3 kg', category: 'Alimento', sale_price: 18000, cost_price: 12000, track_stock: true, min_stock_alert: 2 },
            { name: 'Snacks dentales', category: 'Snacks', sale_price: 4000, cost_price: 2200, track_stock: true, min_stock_alert: 4 },
            { name: 'Shampoo para perros', category: 'Higiene', sale_price: 7000, cost_price: 3800, track_stock: true, min_stock_alert: 2 },
            { name: 'Pipeta antipulgas', category: 'Higiene', sale_price: 9000, cost_price: 5500, track_stock: true, min_stock_alert: 3 },
            { name: 'Collar', category: 'Accesorios', sale_price: 6000, cost_price: 3000, track_stock: true, min_stock_alert: 2 },
            { name: 'Juguete mordedor', category: 'Accesorios', sale_price: 5000, cost_price: 2500, track_stock: true, min_stock_alert: 2 }
        ]
    },
    general: {
        expenseConcepts: ['Insumos', 'Limpieza', 'Proveedor', 'Retiro del dueño', 'Mantenimiento'],
        incomeConcepts: ['Seña', 'Aporte de cambio'],
        expensePlaceholder: 'Ej. Artículos de limpieza',
        incomePlaceholder: 'Ej. Seña',
        categories: ['Productos', 'Bebidas', 'Accesorios', 'Otro'],
        defaultCategory: 'Productos',
        emptyText: 'Los productos que vendés en el mostrador o sumás a un turno. Cargá el primero y controlá el stock desde acá.',
        namePlaceholder: 'Ej. Producto de reventa',
        noStockHint: 'Apagalo para lo que no se agota (un servicio extra, por ejemplo).',
        suggested: []
    }
};

export function getCashProfileKey(business) {
    if (isSportBusiness(business)) return 'sport';
    const category = normalize(`${business?.categories?.name || ''} ${business?.category || ''}`);
    if (/belleza|estetica|peluq|barber|unas|manicur|spa|cosmet|depil|pestan|cejas/.test(category)) return 'beauty';
    if (/salud|consult|medic|kines|odont|nutric|psico|clinic|terap/.test(category)) return 'health';
    if (/mascota|veterin|pet|canin|grooming/.test(category)) return 'pets';
    return 'general';
}

export function getCashProfile(business) {
    return PROFILES[getCashProfileKey(business)];
}

/** Every business but rentals can use the cash register. */
export function hasCashRegister(business) {
    return Boolean(business) && !isRentalBusiness(business);
}

/** Category chips: the profile's own order first, then any other category already in use. */
export function categoriesInUse(profile, products) {
    const used = new Set(products.map(p => p.category).filter(Boolean));
    const ordered = profile.categories.filter(c => used.has(c));
    const extra = [...used].filter(c => !profile.categories.includes(c)).sort((a, b) => a.localeCompare(b, 'es'));
    return [...ordered, ...extra];
}
