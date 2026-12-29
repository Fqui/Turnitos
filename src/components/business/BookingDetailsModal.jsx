import React, { useState, useEffect, useMemo } from 'react';
import { useNotification } from '../../contexts/NotificationContext';
import CustomDropdown from '../common/CustomDropdown';
import { DatePicker, Select, TimePicker } from '../common/controls';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { isRentalBusiness, isSportBusiness } from '../../utils/businessUtils';
import { getCourtSport } from '../../utils/sports';
import RentalPaymentsCard from './RentalPaymentsCard';
import HomeVisitCard from './HomeVisitCard';
import BookingCashCharge from './canteen/BookingCashCharge';
import { useBookingCash } from './canteen/useBookingCash';
import { hasCashRegister } from './canteen/cashProfiles';
import BookingSheetPhone from './portal/mobile/BookingSheetPhone';
import { bookingDeposit, businessRequiresDeposit } from './portal/mobile/bookingMobileUtils';
import { buildWhatsAppUrl } from '../../utils/whatsapp';
import { WHATSAPP_MESSAGE_TYPES, fillWhatsappTemplate, formatBankDetails, getWhatsappTemplate } from '../../utils/whatsappTemplates';

// Booking history in Argentina time, 24 h, whatever the device settings
const formatHistoryTime = (iso) => new Date(iso).toLocaleString('es-AR', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires'
});

const CANTEEN_CATEGORY_ICONS ={ Bebidas: '🥤', Snacks: '🍫', Equipamiento: '🎾', Alquileres: '🏓', Otro: '🛒' };

const BookingDetailsModalContent = ({
    onClose,
    isMobile,
    isPhone = false,
    booking,
    businesses,
    selectedBusinessId,
    onAction,
    formatDisplayDate,
    getStatusLabel,
    onGoToCashRegister,
    onReschedule
}) => {
    const { showToast } = useNotification();

    const biz = businesses?.find(b => String(b.id) === String(selectedBusinessId || booking.business_id || booking.businessId));
    // En celular la acción principal (seña, confirmar, finalizar) queda fija abajo del modal
    const hasPrimaryAction = ['pending', 'deposit_paid', 'confirmed', 'attended'].includes(booking.status);
    const actionBarStyle = isMobile ? {
        position: 'sticky',
        bottom: 0,
        zIndex: 5,
        background: 'var(--bg-card)',
        margin: '4px -16px 0',
        padding: '10px 16px calc(10px + env(safe-area-inset-bottom, 0px))',
        borderTop: '1px solid var(--border)',
        boxShadow: '0 -6px 16px rgba(0,0,0,0.08)'
    } : { marginTop: '4px' };

    const isRental = biz
        ? isRentalBusiness(biz)
        : (booking.business_type === 'venue' || booking.metadata?.business_type === 'venue' || Boolean(booking.guest_count || booking.guestCount));

    const courtId = booking.court_id || booking.courtId || booking.service_id || booking.serviceId;
    const court = (biz?.courts || []).find(c => String(c.id) === String(courtId));
    const service = (biz?.services || []).find(s => String(s.id) === String(booking.service_id || booking.serviceId));
    const resourceName = court?.name || service?.name || booking.resource_name || booking.court_name || booking.service_name || booking.metadata?.resource_name || (isRental ? 'Espacio Completo' : 'Cancha Asignada');
    const specialist = (biz?.specialists || []).find(sp => String(sp.id) === String(booking.specialist_id || booking.specialistId));

    const courtSport = !isRental && (court || biz?.type === 'sport') ? getCourtSport(court, biz) : null;
    const isPadel = courtSport === 'padel';
    const isFutbol = courtSport === 'futbol';

    // Durations
    const rawDurations = biz?.rental_duration_options || biz?.rentalDurationOptions || [];
    const durationOptions = Array.isArray(rawDurations) && rawDurations.length > 0
        ? rawDurations
        : [4, 6, 8, 12, 24];
    const hasMultipleDurations = isRental;

    // Capacity limit
    const maxCapacity = Number(biz?.capacity_limit || biz?.capacity || 100);

    // Court businesses always charge into the cash register; other kinds (except rentals) only once they
    // opened a register, so it doesn't get in the way of whoever doesn't use it. Its articles can be added as extras
    const isSport = !isRental && isSportBusiness(biz);
    const bookingCash = useBookingCash({ businessId: biz?.id, bookingId: booking.id, enabled: !isRental && hasCashRegister(biz) });
    const usesCash = isSport || Boolean(bookingCash.register) || bookingCash.movements.length > 0;

    // Business Catalog Additionals (ONLY additional services / extras, exclude amenities)
    const catalogAdditionals = useMemo(() => {
        const canteenItems = (usesCash ? bookingCash.products : []).map(p => ({
            id: p.id,
            product_id: p.id,
            name: p.name,
            price: Number(p.sale_price || 0),
            icon: CANTEEN_CATEGORY_ICONS[p.category] || '🛒'
        }));

        const list = [
            ...(biz?.additional_services || []),
            ...(biz?.additionalServices || []),
            ...(biz?.extras || []),
            ...canteenItems
        ];
        const unique = [];
        const seen = new Set();

        list.forEach(item => {
            if (typeof item === 'object' && item !== null) {
                const name = item.name || item.label || item.title;
                if (name && !seen.has(name.toLowerCase().trim())) {
                    seen.add(name.toLowerCase().trim());
                    unique.push({
                        id: item.id || Math.random().toString(),
                        name: name.trim(),
                        price: Number(item.price || item.sale_price || 0),
                        ...(item.product_id ? { product_id: item.product_id } : {}),
                        icon: item.icon || '✨'
                    });
                }
            } else if (typeof item === 'string' && item.trim()) {
                if (!seen.has(item.toLowerCase().trim())) {
                    seen.add(item.toLowerCase().trim());
                    unique.push({
                        id: Math.random().toString(),
                        name: item.trim(),
                        price: 0,
                        icon: '✨'
                    });
                }
            }
        });

        return unique;
    }, [biz, bookingCash.products, usesCash]);

    // Parse initial services from booking with full quantity and icon support
    const parseBookingServices = (b) => {
        const raw = b?.selected_services || 
                    b?.selectedServices || 
                    b?.additional_services || 
                    b?.additionalServices || 
                    b?.extras || 
                    b?.metadata?.selectedServices || 
                    b?.metadata?.selected_services || 
                    b?.metadata?.additionalServices || 
                    b?.metadata?.additional_services || 
                    b?.metadata?.extras || 
                    [];
        if (!Array.isArray(raw)) {
            if (typeof raw === 'string' && raw.trim()) {
                const found = catalogAdditionals.find(cat => cat.name.toLowerCase() === raw.trim().toLowerCase());
                return [{
                    id: found?.id || Math.random().toString(),
                    name: raw.trim(),
                    price: found ? found.price : 0,
                    quantity: 1,
                    icon: found?.icon || '✨'
                }];
            }
            return [];
        }
        return raw.map(s => {
            if (typeof s === 'object' && s !== null) {
                const name = s.name || s.label || s.title || 'Adicional';
                const found = catalogAdditionals.find(cat => cat.name.toLowerCase() === name.toLowerCase());
                const productId = s.product_id || found?.product_id;
                return {
                    id: s.id || found?.id || Math.random().toString(),
                    name: name,
                    price: Number(s.price !== undefined ? s.price : (found?.price || 0)),
                    quantity: Math.max(1, parseInt(s.quantity, 10) || 1),
                    icon: s.icon || found?.icon || '✨',
                    ...(productId ? { product_id: productId } : {})
                };
            }
            const nameStr = String(s);
            const found = catalogAdditionals.find(cat => cat.name.toLowerCase() === nameStr.toLowerCase());
            return {
                id: found?.id || Math.random().toString(),
                name: nameStr,
                price: found ? found.price : 0,
                quantity: 1,
                icon: found?.icon || '✨'
            };
        });
    };

    const notes = booking.notes || booking.metadata?.notes || booking.comment || null;
    const email = booking.customer_email || booking.customerEmail || booking.email || null;
    const phone = booking.customer_phone || booking.customerPhone || '';
    const cleanPhone = phone.replace(/\D/g, '');

    // Coupons and discounts detection
    const couponCode = booking.coupon_code || booking.metadata?.coupon_code || booking.metadata?.coupon?.code || null;
    const discountAmount = Number(booking.discount_amount || booking.metadata?.discount_amount || 0);
    const giftBenefit = booking.gift_benefit || booking.metadata?.gift_benefit || null;
    const durationDiscountPct = Number(booking.metadata?.durationDiscountPct || booking.metadata?.duration_discount_pct || 0);
    const durationDiscountAmount = Number(booking.metadata?.durationDiscountAmount || booking.metadata?.duration_discount_amount || 0);

    // Reserva que vino por una publicidad del Home (promo_id). Las reservas nuevas guardan el
    // descuento de la promo aparte (metadata.promo_discount); en las viejas discount_applied
    // incluye también el cupón, así que solo lo tomamos si no hubo cupón.
    const promoId = booking.promo_id || booking.promoId || null;
    const promoTitle = booking.metadata?.promo_title || booking.promo_title || null;
    const promoDiscountAmount = promoId
        ? Math.max(0, Number(
            booking.metadata?.promo_discount ?? (couponCode || discountAmount > 0 ? 0 : (booking.discount_applied || 0))
        ) || 0)
        : 0;

    // Event type and schedule detection
    const initialEventType = booking.metadata?.event_type ||
        booking.metadata?.eventType ||
        booking.event_type ||
        '';
    const [editableEventType, setEditableEventType] = useState(initialEventType);

    const initialTime = (booking.time && booking.time !== '00:00' && booking.time !== '00:00:00') ? booking.time : '';
    const [editableTime, setEditableTime] = useState(initialTime);

    // Turnos de servicios y canchas: datos del cliente, día, servicio/cancha y profesional
    const initialResourceId = String((court ? court.id : (booking.service_id || booking.serviceId)) || '');
    const initialSpecialistId = String(booking.specialist_id || booking.specialistId || '');
    const [editableCustomerName, setEditableCustomerName] = useState('');
    const [editablePhone, setEditablePhone] = useState('');
    const [editableEmail, setEditableEmail] = useState('');
    const [editableDate, setEditableDate] = useState('');
    const [editableResourceId, setEditableResourceId] = useState('');
    const [editableSpecialistId, setEditableSpecialistId] = useState('');

    // State for editing mode and values
    const [isEditing, setIsEditing] = useState(false);
    const [editablePrice, setEditablePrice] = useState(0);
    const [editableDeposit, setEditableDeposit] = useState(0);
    const [editableGuests, setEditableGuests] = useState('');
    const [editableNotes, setEditableNotes] = useState('');
    const [editableServices, setEditableServices] = useState([]);
    const [isSaving, setIsSaving] = useState(false);
    const isSlotBlock = !isRental && !String(booking.id || '').startsWith('blocked-') && Boolean(booking.time);
    const [saveSuccess, setSaveSuccess] = useState(false);

    // Initial duration detection
    // metadata.duration is minutes on manual bookings and hours on some older ones: trust it only when it looks like hours
    const metaDuration = Number(booking.metadata?.duration);
    const initialDurationHours = Number(booking.durationHours) ||
        Number(booking.metadata?.duration_hours) ||
        Number(booking.metadata?.durationHours) ||
        (booking.duration ? Math.round(Number(booking.duration) / 60) : null) ||
        (metaDuration > 0 && metaDuration <= 48 ? metaDuration : null) ||
        (durationOptions.length > 0 ? durationOptions[0] : 8);
    const [editableDuration, setEditableDuration] = useState(initialDurationHours);

    // WhatsApp Menu and Custom Message Modal State
    const [showWhatsappMenu, setShowWhatsappMenu] = useState(false);
    const [previewMessage, setPreviewMessage] = useState(null);
    useBodyScrollLock();

    // Custom extra add form state
    const [showAddCustomExtra, setShowAddCustomExtra] = useState(false);
    const [customExtraName, setCustomExtraName] = useState('');
    const [customExtraPrice, setCustomExtraPrice] = useState('');

    const handleAddCustomExtra = () => {
        if (!customExtraName.trim()) return;
        const priceNum = Math.max(0, Number(customExtraPrice) || 0);
        const newItem = {
            id: Math.random().toString(),
            name: customExtraName.trim(),
            price: priceNum,
            quantity: 1,
            icon: '✨'
        };
        setEditableServices(prev => [...prev, newItem]);
        setEditablePrice(prev => Number(prev) + priceNum);
        setCustomExtraName('');
        setCustomExtraPrice('');
        setShowAddCustomExtra(false);
    };

    // Calculate default deposit if missing: (base price * percentage) + 100% of extras
    const defaultTotalPrice = Number(booking.price || booking.total_price || booking.totalPrice || 0);
    const initialServices = parseBookingServices(booking);
    const initialExtrasSum = initialServices.reduce((sum, item) => sum + (Number(item.price || 0) * (Number(item.quantity) || 1)), 0);
    const initialBasePrice = Number(booking.base_price || booking.basePrice || Math.max(0, defaultTotalPrice + discountAmount + durationDiscountAmount - initialExtrasSum));

    const paymentSettings = biz?.payment_settings || biz?.paymentSettings || {};
    const depositSettings = paymentSettings.deposit || { enabled: false, type: 'percentage', percentage: 30, fixed_amount: 0 };

    let calculatedDefaultDeposit = Number(booking.deposit_amount || booking.depositAmount || booking.metadata?.deposit_amount || booking.metadata?.depositAmount || 0);
    if (!calculatedDefaultDeposit) {
        if (depositSettings.enabled !== false) {
            if (depositSettings.type === 'fixed') {
                calculatedDefaultDeposit = Number(depositSettings.fixed_amount || depositSettings.fixedAmount || 0) + initialExtrasSum;
            } else {
                const pct = depositSettings.percentage !== undefined && depositSettings.percentage !== '' && !isNaN(Number(depositSettings.percentage))
                    ? Number(depositSettings.percentage)
                    : 30;
                calculatedDefaultDeposit = Math.round((initialBasePrice * pct) / 100) + initialExtrasSum;
            }
        } else {
            calculatedDefaultDeposit = Math.round(initialBasePrice * 0.3) + initialExtrasSum;
        }
    }

    const turnInputStyle = {
        width: '100%',
        boxSizing: 'border-box',
        padding: '8px 10px',
        minHeight: '40px',
        borderRadius: '8px',
        border: '1px solid var(--border)',
        background: 'var(--bg-card)',
        color: 'var(--text-primary)',
        fontSize: '16px',
        fontWeight: '600'
    };
    const resourceOptions = court ? (biz?.courts || []) : (biz?.services || []);
    const specialistOptions = biz?.specialists || [];

    const resetTurnFields = () => {
        setEditableCustomerName(booking.customer_name || booking.customerName || '');
        setEditablePhone(phone);
        setEditableEmail(email || '');
        setEditableDate(String(booking.date || '').slice(0, 10));
        setEditableResourceId(initialResourceId);
        setEditableSpecialistId(initialSpecialistId);
    };

    const currentGuests = booking.guest_count || booking.guestCount || booking.metadata?.guestCount || booking.guests || '';

    // Initialize or sync state when booking changes
    useEffect(() => {
        setEditablePrice(defaultTotalPrice);
        setEditableDeposit(calculatedDefaultDeposit);
        setEditableGuests(currentGuests ? String(currentGuests) : '');
        setEditableDuration(initialDurationHours);
        setEditableNotes(notes || '');
        setEditableServices(parseBookingServices(booking));
        setEditableEventType(initialEventType);
        setEditableTime(initialTime);
        resetTurnFields();
        setIsEditing(false);
        setIsSaving(false);
        setSaveSuccess(false);
        setShowWhatsappMenu(false);
        setPreviewMessage(null);
    }, [booking?.id, defaultTotalPrice, calculatedDefaultDeposit, currentGuests, initialDurationHours, notes, initialEventType, initialTime]);

    const activePrice = Number(editablePrice) || 0;
    const activeDeposit = Number(editableDeposit) || 0;
    const pendingBalance = activePrice - activeDeposit > 0 ? activePrice - activeDeposit : 0;
    const rentalPayments = Array.isArray(booking.metadata?.payments) ? booking.metadata.payments : [];
    const rentalPaid = rentalPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    // Once payments are recorded, the balance comes from them instead of the deposit
    const rentalBalance = rentalPayments.length > 0 ? Math.max(0, activePrice - rentalPaid) : pendingBalance;
    const saveRentalPayments = (payments, label) => onAction('update_booking', {
        metadata: { payments },
        historyLabel: label
    });
    // Courts: the balance discounts the deposit already marked as paid, recorded payments and cash register charges.
    // A deposit charged in the register is one of those charges, so it is not discounted twice.
    const [depositMode, setDepositMode] = useState(false);
    // Phone: compact sheet first; the full view stays one tap away (history, cash register, extras)
    const [showFullDetails, setShowFullDetails] = useState(false);
    const depositPaid = booking.status === 'deposit_paid' || Boolean(booking.deposit_paid_at);
    const depositMovementId = booking.metadata?.deposit_cash_movement_id;
    const depositInCash = Boolean(depositMovementId) && bookingCash.movements.some(m => m.id === depositMovementId && !m.voided_at);
    const sportPriorPaid = (depositPaid && !depositInCash ? activeDeposit : 0) + rentalPaid;
    const sportCashCharged = bookingCash.movements
        .filter(m => !m.voided_at)
        .reduce((sum, m) => sum + (Number(m.amount) || 0), 0);
    const sportPending = Math.max(0, activePrice - sportPriorPaid - sportCashCharged);
    const cashMethodLabel = (movement) => (movement?.payment_method === 'transfer' ? 'Transferencia' : 'Efectivo');
    const handleCashCharged = (movement) => {
        Promise.resolve(onAction('update_booking', {
            historyLabel: `Cobrado en caja: $${Number(movement?.amount || 0).toLocaleString('es-AR')} (${cashMethodLabel(movement)})`
        })).catch(() => { /* the charge is already in the register; the history line is a nicety */ });
    };
    // The deposit went into the register: remember which movement it was and mark the deposit as paid if it was not
    const handleDepositCharged = async (movement) => {
        const amount = Number(movement?.amount) || 0;
        setDepositMode(false);
        const historyLabel = `Seña cobrada en caja: $${amount.toLocaleString('es-AR')} (${cashMethodLabel(movement)})`;
        const metadata = { deposit_cash_movement_id: movement.id };
        try {
            // One write each, so neither overwrites the other's history line
            if (booking.status === 'pending') {
                await onAction('confirm_deposit', { depositAmount: amount, metadata, historyLabel });
            } else {
                await onAction('update_booking', { deposit_amount: amount, metadata, historyLabel });
            }
        } catch {
            showToast('La seña quedó en la caja, pero no se pudo actualizar la reserva', 'warning');
        }
    };
    const handleConfirmDepositWithoutCash = () => {
        setDepositMode(false);
        onAction('confirm_deposit', { depositAmount: activeDeposit });
    };
    const extrasSum = editableServices.reduce((sum, item) => sum + (Number(item.price || 0) * (Number(item.quantity) || 1)), 0);
    const baseRentalPrice = Math.max(0, activePrice + discountAmount + promoDiscountAmount + durationDiscountAmount - extrasSum);

    // Helpers for Rental Event Details Tile Grid
    const getDateDetails = (dateStr) => {
        if (!dateStr) return { dayName: '', isWeekend: false };
        try {
            const cleanStr = String(dateStr).split('T')[0];
            const parts = cleanStr.split('-');
            if (parts.length === 3) {
                const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
                const days = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
                const dayName = days[d.getDay()] || '';
                const isWeekend = d.getDay() === 0 || d.getDay() === 5 || d.getDay() === 6;
                return { dayName, isWeekend };
            }
        } catch {
            // fallback
        }
        return { dayName: '', isWeekend: false };
    };

    const getScheduleRange = (timeStr, durationHours) => {
        const dur = Number(durationHours) || 8;
        if (!timeStr || timeStr === '00:00' || timeStr === '00:00:00') {
            return {
                formatted: `Jornada (${dur} hs)`,
                subtext: `${dur} horas contratadas`,
                badge: `${dur} hs`
            };
        }
        const parts = String(timeStr).split(':');
        const h = parseInt(parts[0], 10);
        const m = parseInt(parts[1] || '0', 10);
        if (isNaN(h)) {
            return {
                formatted: `${timeStr} hs`,
                subtext: `${dur} hs contratadas`,
                badge: `${dur} hs`
            };
        }
        const totalMinutes = h * 60 + m + (dur * 60);
        const endTotalHours = Math.floor(totalMinutes / 60);
        const endH = endTotalHours % 24;
        const endM = totalMinutes % 60;
        const endHStr = String(endH).padStart(2, '0');
        const endMStr = String(endM).padStart(2, '0');
        const isNextDay = endTotalHours >= 24;
        const endFormatted = `${endHStr}:${endMStr} hs${isNextDay ? ' (+1 día)' : ''}`;
        const startFormatted = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} hs`;

        return {
            formatted: `${startFormatted} a ${endFormatted}`,
            subtext: `Salida / Check-out: ${endFormatted}`,
            badge: `${dur} hs`
        };
    };

    const dateInfo = getDateDetails(booking.date);
    const scheduleInfo = getScheduleRange(editableTime, editableDuration);
    const isFullCapacity = Number(editableGuests) >= Number(maxCapacity);

    // WhatsApp Message Builder
    const generateWhatsappMessage = (templateType) => {
        if (templateType === 'direct') return '';
        if (!isRental) {
            const bank = paymentSettings.bank_details || {};
            return fillWhatsappTemplate(getWhatsappTemplate(biz, templateType), {
                cliente: booking.customer_name || booking.customerName || '',
                negocio: biz?.name || 'nuestro negocio',
                servicio: service?.name || resourceName,
                profesional: specialist?.name || '',
                fecha: formatDisplayDate(booking.date),
                hora: String(editableTime || booking.time || '').slice(0, 5),
                monto_seña: `$${activeDeposit.toLocaleString('es-AR')}`,
                total: `$${activePrice.toLocaleString('es-AR')}`,
                saldo: `$${pendingBalance.toLocaleString('es-AR')}`,
                cbu: bank.cbu || '',
                alias: bank.alias || '',
                datos_bancarios: formatBankDetails(bank),
                direccion: biz?.address || biz?.location || ''
            });
        }
        const customTemplates = biz?.whatsapp_templates || biz?.metadata?.whatsapp_templates || {};
        const defaultTemplates = {
            pedir_sena: "¡Hola {cliente}! 👋 Te escribimos de *{negocio}* para coordinar tu reserva del *{fecha}* ({invitados}). Para asegurar y reservar la fecha, solicitamos una seña de *${seña}* (Total: ${total}). Quedamos a disposición para pasarte los datos de pago.",
            confirmar_reserva: "¡Hola {cliente}! 🎉 Tu reserva en *{negocio}* para el día *{fecha}* ha sido confirmada con éxito. Recuerda que el saldo pendiente a abonar al ingresar es de *${saldo}*. ¡Te esperamos!",
            recordatorio_saldo: "¡Hola {cliente}! 😊 Te recordamos tu reserva en *{negocio}* para el *{fecha}*. El saldo a abonar al ingresar es de *${saldo}*. Si necesitas consultar algún adicional o detalle, no dudes en escribirnos.",
            ubicacion: "¡Hola {cliente}! 📍 Te enviamos la información de *{negocio}* para tu reserva del *{fecha}*:\nDirección: {direccion}\n¡Cualquier consulta estamos a disposición!"
        };

        const rawTemplate = customTemplates[templateType] || defaultTemplates[templateType] || "";
        const clientName = booking.customer_name || booking.customerName || 'Estimado/a';
        const businessName = biz?.name || 'nuestro espacio';
        const dateFormatted = formatDisplayDate(booking.date);
        const guestsStr = editableGuests ? `${editableGuests} personas` : (isRental ? 'Alquiler del Espacio' : '');
        const totalStr = activePrice.toLocaleString('es-AR');
        const depositStr = activeDeposit.toLocaleString('es-AR');
        const balanceStr = pendingBalance.toLocaleString('es-AR');
        const addressStr = biz?.address || biz?.location || 'Consultar ubicación';
        const extrasStr = editableServices.length > 0 ? editableServices.map(s => s.name).join(', ') : 'Sin adicionales';
        const durationStr = editableDuration ? `${editableDuration} horas` : 'Jornada';
        const eventStr = editableEventType || 'Evento';
        const timeStr = editableTime ? `a las ${editableTime} hs` : '';

        return rawTemplate
            .replace(/{cliente}/gi, clientName)
            .replace(/{nombre}/gi, clientName)
            .replace(/{negocio}/gi, businessName)
            .replace(/{fecha}/gi, dateFormatted)
            .replace(/{invitados}/gi, guestsStr)
            .replace(/{total}/gi, totalStr)
            .replace(/{seña}/gi, depositStr)
            .replace(/{sena}/gi, depositStr)
            .replace(/{saldo}/gi, balanceStr)
            .replace(/{direccion}/gi, addressStr)
            .replace(/{adicionales}/gi, extrasStr)
            .replace(/{duracion}/gi, durationStr)
            .replace(/{evento}/gi, eventStr)
            .replace(/{horario}/gi, timeStr);
    };

    const handleSendWhatsapp = (templateType) => {
        if (!cleanPhone) {
            showToast('El cliente no tiene un teléfono válido registrado', 'warning');
            return;
        }
        if (templateType === 'direct') {
            window.open(buildWhatsAppUrl(phone), '_blank');
            setShowWhatsappMenu(false);
            return;
        }
        const text = generateWhatsappMessage(templateType);
        window.open(buildWhatsAppUrl(phone, text), '_blank');
        setShowWhatsappMenu(false);
    };

    const handleOpenPreview = (templateType, title) => {
        const text = generateWhatsappMessage(templateType);
        setPreviewMessage({ title, text, templateType });
        setShowWhatsappMenu(false);
    };

    // Additional services handlers
    const handleToggleCatalogExtra = (catalogItem) => {
        const existsIndex = editableServices.findIndex(item => item.name.toLowerCase() === catalogItem.name.toLowerCase());
        let updated;
        const itemPrice = Number(catalogItem.price || 0);

        if (existsIndex >= 0) {
            updated = editableServices.map((item, idx) => {
                if (idx === existsIndex) {
                    return { ...item, quantity: (item.quantity || 1) + 1 };
                }
                return item;
            });
            setEditableServices(updated);
            setEditablePrice(activePrice + itemPrice);
        } else {
            updated = [...editableServices, {
                id: catalogItem.id || Math.random().toString(),
                name: catalogItem.name,
                price: itemPrice,
                quantity: 1,
                icon: catalogItem.icon || '✨',
                ...(catalogItem.product_id ? { product_id: catalogItem.product_id } : {})
            }];
            setEditableServices(updated);
            setEditablePrice(activePrice + itemPrice);
        }
    };

    const handleQuantityChange = (index, delta) => {
        const currentQty = Number(editableServices[index]?.quantity || 1);
        const newQty = currentQty + delta;
        const itemPrice = Number(editableServices[index]?.price || 0);

        if (newQty <= 0) {
            handleRemoveExtra(index);
        } else {
            const updated = editableServices.map((item, idx) => {
                if (idx === index) {
                    return { ...item, quantity: newQty };
                }
                return item;
            });
            setEditableServices(updated);
            setEditablePrice(Math.max(0, activePrice + (delta * itemPrice)));
        }
    };

    const handleRemoveExtra = (index) => {
        const removedPrice = Number(editableServices[index]?.price || 0);
        const removedQty = Number(editableServices[index]?.quantity || 1);
        const totalDeduct = removedPrice * removedQty;

        const updated = editableServices.filter((_, idx) => idx !== index);
        setEditableServices(updated);
        setEditablePrice(Math.max(0, activePrice - totalDeduct));
    };

    const handleEditExtraPrice = (index, newPrice) => {
        const priceNum = parseFloat(newPrice) || 0;
        const oldPrice = Number(editableServices[index]?.price || 0);
        const qty = Number(editableServices[index]?.quantity || 1);
        const diff = (priceNum - oldPrice) * qty;

        const updated = editableServices.map((item, idx) => {
            if (idx === index) {
                return { ...item, price: priceNum };
            }
            return item;
        });

        setEditableServices(updated);
        setEditablePrice(Math.max(0, activePrice + diff));
    };

    // Save changes to database
    const handleSaveChanges = async () => {
        if (isRental && editableGuests) {
            const numGuests = parseInt(editableGuests, 10);
            if (isNaN(numGuests) || numGuests < 1) {
                showToast('La cantidad de personas debe ser mayor a 0', 'warning');
                return;
            }
            if (numGuests > maxCapacity) {
                showToast(`La cantidad de personas (${numGuests}) supera el límite permitido (${maxCapacity})`, 'warning');
                return;
            }
        }

        try {
            setIsSaving(true);
            const calculatedExtrasSum = editableServices.reduce((sum, item) => sum + (Number(item.price || 0) * (Number(item.quantity) || 1)), 0);

            const updatePayload = {
                price: activePrice,
                total_price: activePrice,
                deposit_amount: activeDeposit,
                guest_count: isRental && editableGuests ? parseInt(editableGuests, 10) : null,
                duration: isRental && editableDuration ? Number(editableDuration) * 60 : (booking.duration || 60),
                time: editableTime || booking.time || '00:00',
                selected_services: editableServices,
                services_total: calculatedExtrasSum,
                notes: editableNotes,
                metadata: {
                    ...(booking.metadata || {}),
                    notes: editableNotes,
                    deposit_amount: activeDeposit,
                    depositAmount: activeDeposit,
                    guestCount: isRental && editableGuests ? parseInt(editableGuests, 10) : null,
                    guest_count: isRental && editableGuests ? parseInt(editableGuests, 10) : null,
                    duration: isRental && editableDuration ? Number(editableDuration) * 60 : (booking.metadata?.duration || null),
                    duration_hours: isRental && editableDuration ? Number(editableDuration) : (booking.metadata?.duration_hours || null),
                    durationHours: isRental && editableDuration ? Number(editableDuration) : (booking.metadata?.durationHours || null),
                    event_type: editableEventType || null,
                    eventType: editableEventType || null,
                    time: editableTime || booking.time || '00:00',
                    selectedServices: editableServices
                }
            };

            if (!isRental) {
                const name = editableCustomerName.trim();
                if (!name) {
                    showToast('Poné el nombre del cliente', 'warning');
                    setIsSaving(false);
                    return;
                }
                if (!editableDate) {
                    showToast('Elegí el día del turno', 'warning');
                    setIsSaving(false);
                    return;
                }
                updatePayload.customer_name = name;
                updatePayload.customer_phone = editablePhone.trim();
                updatePayload.customer_email = editableEmail.trim() || null;
                updatePayload.date = editableDate;
                if (editableResourceId && editableResourceId !== initialResourceId) {
                    if (court) {
                        updatePayload.court_id = editableResourceId;
                    } else {
                        updatePayload.service_id = editableResourceId;
                        const newService = (biz?.services || []).find(sv => String(sv.id) === editableResourceId);
                        const newDuration = Number(newService?.duration);
                        if (newDuration > 0) updatePayload.duration = newDuration;
                    }
                }
                if (editableSpecialistId !== initialSpecialistId) {
                    updatePayload.specialist_id = editableSpecialistId || null;
                }
            }

            await onAction('update_booking', updatePayload);

            setIsSaving(false);
            setIsEditing(false);
            setSaveSuccess(true);
            showToast('✓ Cambios guardados correctamente', 'success');
            setTimeout(() => setSaveSuccess(false), 3000);
        } catch (err) {
            console.error('Error saving booking changes:', err);
            setIsSaving(false);
            showToast('Error al guardar los cambios en la reserva', 'error');
        }
    };

    const handleCancelEdit = () => {
        setEditablePrice(defaultTotalPrice);
        setEditableDeposit(calculatedDefaultDeposit);
        setEditableGuests(currentGuests ? String(currentGuests) : '');
        setEditableDuration(initialDurationHours);
        setEditableNotes(notes || '');
        setEditableServices(parseBookingServices(booking));
        setEditableEventType(initialEventType);
        setEditableTime(initialTime);
        resetTurnFields();
        setShowAddCustomExtra(false);
        setCustomExtraName('');
        setCustomExtraPrice('');
        setIsEditing(false);
    };

    const isBlockedBooking = booking.status === 'blocked' || booking.is_blocked;
    if (isPhone && !isRental && !isBlockedBooking && !isEditing && !showFullDetails) {
        const chargeDepositInCash = usesCash && bookingCash.canCharge && !bookingCash.error;
        // activeDeposit is only a suggestion: without a deposit rule the booking goes straight to confirming
        const hasDeposit = bookingDeposit(booking) > 0 || businessRequiresDeposit(biz);
        const openWhatsappMenu = () => {
            if (!cleanPhone) {
                handleSendWhatsapp('direct');
                return;
            }
            setShowFullDetails(true);
            setShowWhatsappMenu(true);
            setTimeout(() => document.getElementById('booking-whatsapp-menu')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
        };
        const handlePrimary = () => {
            if (booking.status === 'pending' && hasDeposit && activeDeposit > 0) {
                // Courts with a cash register: the deposit is charged in the register (full view)
                if (chargeDepositInCash) {
                    setShowFullDetails(true);
                    setDepositMode(true);
                    setTimeout(() => document.getElementById('booking-cash-charge')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
                } else {
                    onAction('confirm_deposit', { depositAmount: activeDeposit });
                }
            } else if (booking.status === 'pending' || booking.status === 'deposit_paid') {
                onAction('confirm_booking');
            } else if (booking.status === 'confirmed' || booking.status === 'attended') {
                onAction('complete_booking');
            }
        };
        return (
            <BookingSheetPhone
                booking={booking}
                business={biz}
                serviceName={service?.name || resourceName}
                resourceLabel={specialist ? 'Profesional' : (court ? 'Cancha' : 'Profesional')}
                resourceName={specialist?.name || (court ? court.name : '')}
                price={activePrice}
                deposit={hasDeposit ? activeDeposit : 0}
                depositPaid={depositPaid}
                notes={notes}
                onClose={onClose}
                onWhatsapp={openWhatsappMenu}
                onPrimary={handlePrimary}
                onReschedule={onReschedule ? () => onReschedule(booking) : null}
                onEdit={() => setIsEditing(true)}
                onCancel={() => onAction('cancel')}
                onShowFull={() => setShowFullDetails(true)}
            />
        );
    }

    if (isBlockedBooking) {
        return (
            <div className="booking-details-modal" style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                background: 'rgba(0,0,0,0.6)',
                display: 'flex',
                alignItems: isMobile ? 'flex-end' : 'center',
                justifyContent: 'center',
                zIndex: 1000,
                backdropFilter: 'blur(6px)',
                padding: isMobile ? '0' : '16px'
            }} onClick={onClose}>
                <div style={{
                    background: 'var(--bg-card)',
                    padding: isMobile ? '24px 20px 32px' : '28px 32px',
                    borderRadius: isMobile ? '24px 24px 0 0' : '20px',
                    width: '100%',
                    maxWidth: isMobile ? '100%' : '420px',
                    boxShadow: '0 24px 70px rgba(0,0,0,0.35)',
                    border: '1px solid var(--border)',
                    textAlign: 'center',
                    fontFamily: 'var(--font-sans, "Plus Jakarta Sans Variable", "Plus Jakarta Sans Fallback", system-ui, sans-serif)'
                }} onClick={e => e.stopPropagation()}>
                    <div style={{
                        width: '56px',
                        height: '56px',
                        borderRadius: '16px',
                        background: 'rgba(75, 85, 99, 0.25)',
                        border: '1px solid rgba(107, 114, 128, 0.4)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '28px',
                        margin: '0 auto 16px'
                    }}>
                        🔒
                    </div>

                    <h3 style={{
                        margin: '0 0 6px 0',
                        fontSize: '19px',
                        fontWeight: '800',
                        color: 'var(--text-primary)'
                    }}>
                        {isSlotBlock ? 'Horario Bloqueado' : 'Fecha Bloqueada'}
                    </h3>

                    <div style={{
                        fontSize: '14px',
                        color: 'var(--text-secondary)',
                        margin: '0 0 16px 0',
                        lineHeight: '1.4'
                    }}>
                        <div style={{ fontWeight: '700', color: 'var(--text-primary)' }}>
                            📅 {formatDisplayDate(booking.date)}{isSlotBlock ? ` · ${booking.time} hs` : ''}
                        </div>
                        {booking.customer_name && booking.customer_name !== 'BLOQUEADO' && (
                            <div style={{ fontSize: '13px', marginTop: '4px', opacity: 0.85 }}>
                                Motivo: {booking.customer_name}
                            </div>
                        )}
                    </div>

                    <p style={{
                        fontSize: '13px',
                        color: 'var(--text-muted, #9CA3AF)',
                        margin: '0 0 24px 0'
                    }}>
                        {isSlotBlock
                            ? '¿Querés desbloquear este horario para que vuelva a estar disponible?'
                            : '¿Deseas desbloquear esta fecha para que vuelva a estar disponible para reservas?'}
                    </p>

                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                        gap: '10px'
                    }}>
                        <button
                            type="button"
                            onClick={onClose}
                            style={{
                                padding: '12px 16px',
                                borderRadius: '12px',
                                border: '1px solid var(--border)',
                                background: 'var(--bg-main)',
                                color: 'var(--text-primary)',
                                fontSize: '14px',
                                fontWeight: '700',
                                cursor: 'pointer',
                                transition: 'all 0.2s'
                            }}
                        >
                            Cancelar
                        </button>

                        <button
                            type="button"
                            onClick={() => onAction('unblock')}
                            style={{
                                padding: '12px 16px',
                                borderRadius: '12px',
                                border: 'none',
                                background: '#059669',
                                color: 'white',
                                fontSize: '14px',
                                fontWeight: '700',
                                cursor: 'pointer',
                                transition: 'all 0.2s',
                                boxShadow: '0 4px 12px rgba(5, 150, 105, 0.3)'
                            }}
                        >
                            🔓 Desbloquear
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="booking-details-modal" style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: isMobile ? 'flex-end' : 'center',
            justifyContent: 'center',
            zIndex: 1000,
            backdropFilter: 'blur(6px)',
            padding: isMobile ? '0' : '16px'
        }} onClick={onClose}>
            <div style={{
                background: 'var(--bg-card)',
                padding: isMobile ? '16px 16px 0 16px' : '22px 28px',
                borderRadius: isMobile ? '24px 24px 0 0' : '20px',
                width: '100%',
                maxWidth: isMobile ? '100%' : '680px',
                boxShadow: '0 24px 70px rgba(0,0,0,0.35)',
                border: '1px solid var(--border)',
                maxHeight: isMobile ? '92dvh' : '90vh',
                overflowY: 'auto',
                // En celular nada puede ensanchar la hoja: los campos se achican al ancho de la pantalla
                overflowX: 'hidden'
            }} onClick={e => e.stopPropagation()}>
                {/* Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                        {!(isMobile && isEditing) && <span style={{ fontSize: '24px' }}>{isRental ? '🏡' : '📋'}</span>}
                        <div style={{ minWidth: 0 }}>
                            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '800', color: 'var(--text-primary)' }}>
                                {isRental ? 'Detalle de Reserva' : 'Detalle del Turno'}
                            </h3>
                            {isRental && (
                                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: '600' }}>
                                    {resourceName || biz?.name || 'Alquiler de Espacio'}
                                </div>
                            )}
                        </div>
                        {saveSuccess && (
                            <span style={{
                                fontSize: '11px',
                                color: '#00E676',
                                background: 'rgba(0, 230, 118, 0.12)',
                                padding: '2px 8px',
                                borderRadius: '6px',
                                fontWeight: '700'
                            }}>
                                ✓ Guardado
                            </span>
                        )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '4px' : '8px', flexShrink: 0 }}>
                        {!isEditing ? (
                            <button
                                onClick={() => setIsEditing(true)}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '6px 12px',
                                    minHeight: isMobile ? '40px' : 'auto',
                                    borderRadius: '8px',
                                    border: '1px solid var(--border)',
                                    background: 'var(--bg-main)',
                                    color: 'var(--text-primary)',
                                    fontSize: '12px',
                                    fontWeight: '700',
                                    cursor: 'pointer'
                                }}
                                title="Editar datos y adicionales de la reserva"
                            >
                                <span>✏️</span> Editar Reserva
                            </button>
                        ) : (
                            <div style={{ display: 'flex', gap: '6px' }}>
                                <button
                                    onClick={handleCancelEdit}
                                    style={{
                                        padding: '6px 12px',
                                        minHeight: isMobile ? '40px' : 'auto',
                                        borderRadius: '8px',
                                        border: '1px solid var(--border)',
                                        background: 'var(--bg-main)',
                                        color: 'var(--text-secondary)',
                                        fontSize: '12px',
                                        fontWeight: '600',
                                        cursor: 'pointer'
                                    }}
                                >
                                    Cancelar
                                </button>
                                <button
                                    onClick={handleSaveChanges}
                                    disabled={isSaving}
                                    style={{
                                        padding: '6px 14px',
                                        minHeight: isMobile ? '40px' : 'auto',
                                        borderRadius: '8px',
                                        border: 'none',
                                        background: 'var(--primary-paddle)',
                                        color: 'white',
                                        fontSize: '12px',
                                        fontWeight: '700',
                                        cursor: 'pointer',
                                        boxShadow: '0 2px 8px rgba(0, 230, 118, 0.3)'
                                    }}
                                >
                                    {isSaving ? 'Guardando...' : (isMobile ? 'Guardar' : '💾 Guardar')}
                                </button>
                            </div>
                        )}
                        <button onClick={onClose} aria-label="Cerrar" style={{ background: 'transparent', border: 'none', fontSize: isMobile ? '28px' : '22px', cursor: 'pointer', color: 'var(--text-secondary)', marginLeft: '4px', width: isMobile ? '44px' : 'auto', height: isMobile ? '44px' : 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>&times;</button>
                    </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '10px' }}>
                    {/* Booking Source Banner */}
                    {(() => {
                        const isMarketplace = booking.metadata?.booking_source === 'marketplace' || 
                                              booking.booking_source === 'marketplace' || 
                                              booking.bookingSource === 'marketplace' || 
                                              booking.metadata?.source === 'marketplace';
                        const isManual = booking.metadata?.booking_source === 'manual' ||
                                         booking.booking_source === 'manual' ||
                                         booking.bookingSource === 'manual';
                        return (
                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '8px 12px',
                                background: isMarketplace ? 'rgba(0, 230, 118, 0.08)' : 'var(--bg-main)',
                                border: isMarketplace ? '1px solid rgba(0, 230, 118, 0.3)' : '1px solid var(--border)',
                                borderRadius: '10px',
                                fontSize: '12px'
                            }}>
                                <span style={{ color: 'var(--text-secondary)', fontWeight: '600' }}>Canal de Origen:</span>
                                {isMarketplace ? (
                                    <span style={{ fontWeight: '800', color: 'var(--primary-paddle)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                        <span>🌐</span> TurnitosLR (Marketplace)
                                    </span>
                                ) : isManual ? (
                                    <span style={{ fontWeight: '700', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                        <span>✍️</span> Cargada en el panel
                                    </span>
                                ) : (
                                    <span style={{ fontWeight: '700', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                        <span>🔗</span> Link Directo / Bio
                                    </span>
                                )}
                            </div>
                        );
                    })()}

                    {/* Reserva originada por una publicidad del Home */}
                    {promoId && (
                        <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                            padding: '8px 12px',
                            background: 'rgba(233, 30, 99, 0.08)',
                            border: '1px solid rgba(233, 30, 99, 0.3)',
                            borderRadius: '10px',
                            fontSize: '12px'
                        }}>
                            <span style={{ fontWeight: '800', color: '#E91E63', display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                                <span>📢</span>
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    Promo: {promoTitle || 'Publicidad TurnitosLR'}
                                </span>
                            </span>
                            {promoDiscountAmount > 0 && (
                                <span style={{ fontWeight: '800', color: '#E91E63', whiteSpace: 'nowrap' }}>
                                    −${promoDiscountAmount.toLocaleString('es-AR')}
                                </span>
                            )}
                        </div>
                    )}

                    {/* BRANCH: RENTAL SPECIALIZED VIEW VS SPORTS COURT VIEW */}
                    {isRental ? (
                        <>
                            {/* EVENT DETAILS TILES GRID (4 Metric Cards) */}
                            <div style={{
                                display: 'grid',
                                gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)',
                                gap: '8px'
                            }}>
                                {/* Tile 1: Fecha */}
                                <div style={{
                                    background: 'var(--bg-main)',
                                    borderRadius: '12px',
                                    border: '1px solid var(--border)',
                                    padding: '11px 13px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    justifyContent: 'space-between',
                                    minHeight: '84px',
                                    boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                            <span style={{ fontSize: '13px' }}>📅</span>
                                            <span style={{ fontSize: '10px', fontWeight: '800', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                Fecha
                                            </span>
                                        </div>
                                        {dateInfo.dayName && (
                                            <span style={{
                                                fontSize: '10px',
                                                fontWeight: '700',
                                                padding: '1px 6px',
                                                borderRadius: '5px',
                                                background: dateInfo.isWeekend ? 'rgba(245, 158, 11, 0.12)' : 'rgba(0,0,0,0.04)',
                                                color: dateInfo.isWeekend ? '#D97706' : 'var(--text-secondary)'
                                            }}>
                                                {dateInfo.dayName}
                                            </span>
                                        )}
                                    </div>
                                    <div style={{ fontSize: '15px', fontWeight: '800', color: 'var(--text-primary)', lineHeight: '1.2', margin: '4px 0 2px' }}>
                                        {formatDisplayDate(booking.date)}
                                    </div>
                                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                        {dateInfo.isWeekend ? '🎉 Fin de semana' : 'Día de semana'}
                                    </div>
                                </div>

                                {/* Tile 2: Horario & Duración */}
                                <div style={{
                                    background: 'var(--bg-main)',
                                    borderRadius: '12px',
                                    border: '1px solid var(--border)',
                                    padding: '11px 13px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    justifyContent: 'space-between',
                                    minHeight: '84px',
                                    boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                            <span style={{ fontSize: '13px' }}>⏱️</span>
                                            <span style={{ fontSize: '10px', fontWeight: '800', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                Horario
                                            </span>
                                        </div>
                                        <span style={{
                                            fontSize: '10px',
                                            fontWeight: '800',
                                            padding: '1px 6px',
                                            borderRadius: '5px',
                                            background: 'rgba(59, 130, 246, 0.12)',
                                            color: '#2563EB'
                                        }}>
                                            {scheduleInfo.badge}
                                        </span>
                                    </div>

                                    {isEditing ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', margin: '3px 0' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <span style={{ fontSize: '10px', color: 'var(--text-secondary)', minWidth: '32px' }}>Inicio:</span>
                                                <TimePicker
                                                    size="sm"
                                                    aria-label="Inicio"
                                                    title="Hora de inicio"
                                                    value={editableTime}
                                                    onChange={setEditableTime}
                                                />
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <span style={{ fontSize: '10px', color: 'var(--text-secondary)', minWidth: '32px' }}>Horas:</span>
                                                <CustomDropdown
                                                    size="compact"
                                                    value={editableDuration || 8}
                                                    options={durationOptions.map(h => ({
                                                        value: h,
                                                        label: `${h} hs`
                                                    }))}
                                                    onChange={(val) => setEditableDuration(Number(val))}
                                                />
                                            </div>
                                        </div>
                                    ) : (
                                        <>
                                            <div style={{ fontSize: '14px', fontWeight: '800', color: 'var(--text-primary)', lineHeight: '1.2', margin: '4px 0 2px' }}>
                                                {scheduleInfo.formatted}
                                            </div>
                                            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                                {scheduleInfo.subtext}
                                            </div>
                                        </>
                                    )}
                                </div>

                                {/* Tile 3: Invitados */}
                                <div style={{
                                    background: 'var(--bg-main)',
                                    borderRadius: '12px',
                                    border: '1px solid var(--border)',
                                    padding: '11px 13px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    justifyContent: 'space-between',
                                    minHeight: '84px',
                                    boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                            <span style={{ fontSize: '13px' }}>👥</span>
                                            <span style={{ fontSize: '10px', fontWeight: '800', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                Invitados
                                            </span>
                                        </div>
                                        <span style={{
                                            fontSize: '10px',
                                            fontWeight: '700',
                                            color: 'var(--text-muted)'
                                        }}>
                                            Máx: {maxCapacity}
                                        </span>
                                    </div>

                                    {isEditing ? (
                                        <div style={{ margin: '4px 0 2px' }}>
                                            <input
                                                type="number"
                                                min="1"
                                                max={maxCapacity}
                                                value={editableGuests}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    if (val !== '' && Number(val) > maxCapacity) {
                                                        setEditableGuests(String(maxCapacity));
                                                    } else {
                                                        setEditableGuests(val);
                                                    }
                                                }}
                                                placeholder={`Máx ${maxCapacity}`}
                                                style={{
                                                    width: '100%',
                                                    padding: '4px 6px',
                                                    borderRadius: '6px',
                                                    border: '1px solid var(--border)',
                                                    fontSize: '13px',
                                                    fontWeight: '700',
                                                    background: 'var(--bg-card)',
                                                    color: 'var(--text-primary)'
                                                }}
                                            />
                                        </div>
                                    ) : (
                                        <div style={{ fontSize: '15px', fontWeight: '800', color: 'var(--text-primary)', lineHeight: '1.2', margin: '4px 0 2px' }}>
                                            {editableGuests ? `${editableGuests} personas` : 'Sin especificar'}
                                        </div>
                                    )}

                                    <div style={{
                                        fontSize: '11px',
                                        fontWeight: isFullCapacity ? '700' : '500',
                                        color: isFullCapacity ? '#D97706' : 'var(--text-muted)'
                                    }}>
                                        {isFullCapacity ? '⚠️ Aforo al 100%' : `Capacidad permitida: ${maxCapacity}`}
                                    </div>
                                </div>

                                {/* Tile 4: Tipo de Evento */}
                                <div style={{
                                    background: 'var(--bg-main)',
                                    borderRadius: '12px',
                                    border: '1px solid var(--border)',
                                    padding: '11px 13px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    justifyContent: 'space-between',
                                    minHeight: '84px',
                                    boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
                                }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                            <span style={{ fontSize: '13px' }}>🎈</span>
                                            <span style={{ fontSize: '10px', fontWeight: '800', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                Evento
                                            </span>
                                        </div>
                                        <span style={{
                                            fontSize: '9px',
                                            fontWeight: '700',
                                            padding: '1px 5px',
                                            borderRadius: '4px',
                                            background: 'rgba(236, 72, 153, 0.12)',
                                            color: '#DB2777'
                                        }}>
                                            Festejo
                                        </span>
                                    </div>

                                    {isEditing ? (
                                        <div style={{ margin: '4px 0 2px' }}>
                                            <input
                                                type="text"
                                                list="eventTypesList"
                                                value={editableEventType}
                                                onChange={(e) => setEditableEventType(e.target.value)}
                                                placeholder="Ej. Cumpleaños, Asado..."
                                                style={{
                                                    width: '100%',
                                                    padding: '4px 6px',
                                                    borderRadius: '6px',
                                                    border: '1px solid var(--border)',
                                                    fontSize: '12px',
                                                    fontWeight: '700',
                                                    background: 'var(--bg-card)',
                                                    color: 'var(--text-primary)'
                                                }}
                                            />
                                            <datalist id="eventTypesList">
                                                <option value="Cumpleaños" />
                                                <option value="Familiar / Asado" />
                                                <option value="Fiesta Infantil" />
                                                <option value="Bautismo / Comunión" />
                                                <option value="Despedida de Año" />
                                                <option value="Reunión de Amigos" />
                                                <option value="Corporativo / Empresa" />
                                                <option value="Casamiento / Civil" />
                                            </datalist>
                                        </div>
                                    ) : (
                                        <div style={{
                                            fontSize: '15px',
                                            fontWeight: '800',
                                            color: 'var(--text-primary)',
                                            lineHeight: '1.2',
                                            margin: '4px 0 2px',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap'
                                        }}>
                                            {editableEventType || 'Alquiler General'}
                                        </div>
                                    )}

                                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                        Celebración privada
                                    </div>
                                </div>
                            </div>

                            {/* CUSTOMER INFO & WHATSAPP HUB */}
                            <div style={{
                                padding: '12px 14px',
                                background: 'var(--bg-main)',
                                borderRadius: '14px',
                                border: '1px solid var(--border)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '10px'
                            }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
                                    <div>
                                        <label style={{ display: 'block', fontSize: '10px', color: 'var(--text-secondary)', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '2px' }}>
                                            👤 Cliente Responsable
                                        </label>
                                        <div style={{ fontWeight: '800', color: 'var(--text-primary)', fontSize: '16px' }}>
                                            {booking.customer_name || booking.customerName || 'Cliente sin nombre'}
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px', fontSize: '13px', color: 'var(--text-secondary)' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                <span>📱</span>
                                                <span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{phone || 'Sin teléfono'}</span>
                                            </div>
                                            {email && (
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
                                                    <span>📧</span>
                                                    <span>{email}</span>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {cleanPhone && (
                                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                            <button
                                                type="button"
                                                onClick={() => handleSendWhatsapp('direct')}
                                                style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '6px',
                                                    padding: '8px 12px',
                                                    borderRadius: '10px',
                                                    border: '1px solid #25D366',
                                                    background: 'rgba(37, 211, 102, 0.12)',
                                                    color: '#25D366',
                                                    fontSize: '12px',
                                                    fontWeight: '700',
                                                    cursor: 'pointer',
                                                    transition: 'all 0.2s',
                                                    whiteSpace: 'nowrap'
                                                }}
                                                title="Abrir chat directo de WhatsApp con el cliente"
                                            >
                                                <span>📲</span> Chat WhatsApp
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => setShowWhatsappMenu(!showWhatsappMenu)}
                                                style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    gap: '5px',
                                                    padding: '8px 12px',
                                                    borderRadius: '10px',
                                                    border: '1px solid var(--border)',
                                                    background: showWhatsappMenu ? 'var(--primary-paddle)' : 'var(--bg-card)',
                                                    color: showWhatsappMenu ? 'white' : 'var(--text-primary)',
                                                    fontSize: '12px',
                                                    fontWeight: '700',
                                                    cursor: 'pointer',
                                                    transition: 'all 0.2s',
                                                    whiteSpace: 'nowrap'
                                                }}
                                                title="Ver opciones de mensajes automáticos"
                                            >
                                                <span>💬 Mensajes Rápidos</span>
                                                <span style={{ fontSize: '9px' }}>{showWhatsappMenu ? '▲' : '▼'}</span>
                                            </button>
                                        </div>
                                    )}
                                </div>

                                {/* Expandable WhatsApp templates */}
                                {cleanPhone && showWhatsappMenu && (
                                    <div style={{
                                        padding: '10px 12px',
                                        background: 'var(--bg-card)',
                                        borderRadius: '10px',
                                        border: '1px solid rgba(37, 211, 102, 0.3)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '8px'
                                    }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <span style={{ fontSize: '11px', fontWeight: '700', color: '#25D366', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                                                ⚡ Plantillas Rápidas para Alquiler:
                                            </span>
                                            <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                                                Usa ✏️ para editar antes de enviar
                                            </span>
                                        </div>

                                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '6px' }}>
                                            <div style={{ display: 'flex', gap: '4px' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => handleSendWhatsapp('pedir_sena')}
                                                    style={{
                                                        flex: 1,
                                                        padding: '7px 10px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border)',
                                                        background: 'var(--bg-main)',
                                                        color: 'var(--text-primary)',
                                                        fontSize: '11px',
                                                        fontWeight: '600',
                                                        cursor: 'pointer',
                                                        textAlign: 'left'
                                                    }}
                                                >
                                                    💳 <strong>Pedir Seña</strong>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenPreview('pedir_sena', 'Pedir Seña')}
                                                    style={{
                                                        padding: '7px 8px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border)',
                                                        background: 'var(--bg-main)',
                                                        fontSize: '11px',
                                                        cursor: 'pointer'
                                                    }}
                                                    title="Editar texto antes de enviar"
                                                >
                                                    ✏️
                                                </button>
                                            </div>

                                            <div style={{ display: 'flex', gap: '4px' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => handleSendWhatsapp('confirmar_reserva')}
                                                    style={{
                                                        flex: 1,
                                                        padding: '7px 10px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border)',
                                                        background: 'var(--bg-main)',
                                                        color: 'var(--text-primary)',
                                                        fontSize: '11px',
                                                        fontWeight: '600',
                                                        cursor: 'pointer',
                                                        textAlign: 'left'
                                                    }}
                                                >
                                                    🎉 <strong>Confirmar Reserva</strong>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenPreview('confirmar_reserva', 'Confirmar Reserva')}
                                                    style={{
                                                        padding: '7px 8px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border)',
                                                        background: 'var(--bg-main)',
                                                        fontSize: '11px',
                                                        cursor: 'pointer'
                                                    }}
                                                    title="Editar texto antes de enviar"
                                                >
                                                    ✏️
                                                </button>
                                            </div>

                                            <div style={{ display: 'flex', gap: '4px' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => handleSendWhatsapp('recordatorio_saldo')}
                                                    style={{
                                                        flex: 1,
                                                        padding: '7px 10px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border)',
                                                        background: 'var(--bg-main)',
                                                        color: 'var(--text-primary)',
                                                        fontSize: '11px',
                                                        fontWeight: '600',
                                                        cursor: 'pointer',
                                                        textAlign: 'left'
                                                    }}
                                                >
                                                    ⏰ <strong>Recordatorio Saldo al Ingreso</strong>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenPreview('recordatorio_saldo', 'Recordatorio de Saldo')}
                                                    style={{
                                                        padding: '7px 8px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border)',
                                                        background: 'var(--bg-main)',
                                                        fontSize: '11px',
                                                        cursor: 'pointer'
                                                    }}
                                                    title="Editar texto antes de enviar"
                                                >
                                                    ✏️
                                                </button>
                                            </div>

                                            <div style={{ display: 'flex', gap: '4px' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => handleSendWhatsapp('ubicacion')}
                                                    style={{
                                                        flex: 1,
                                                        padding: '7px 10px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border)',
                                                        background: 'var(--bg-main)',
                                                        color: 'var(--text-primary)',
                                                        fontSize: '11px',
                                                        fontWeight: '600',
                                                        cursor: 'pointer',
                                                        textAlign: 'left'
                                                    }}
                                                >
                                                    📍 <strong>Enviar Ubicación & Cómo Llegar</strong>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenPreview('ubicacion', 'Ubicación')}
                                                    style={{
                                                        padding: '7px 8px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border)',
                                                        background: 'var(--bg-main)',
                                                        fontSize: '11px',
                                                        cursor: 'pointer'
                                                    }}
                                                    title="Editar texto antes de enviar"
                                                >
                                                    ✏️
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* ADDITIONAL SERVICES & EXTRAS SECTION */}
                            <div style={{
                                padding: '12px 14px',
                                background: 'var(--bg-main)',
                                borderRadius: '14px',
                                border: '1px solid var(--border)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '8px'
                            }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <span>✨</span> Servicios y Adicionales ({editableServices.length})
                                    </span>
                                    {extrasSum > 0 && (
                                        <span style={{ fontSize: '11px', fontWeight: '800', color: 'var(--primary-paddle)' }}>
                                            Total Extras: +${extrasSum.toLocaleString('es-AR')}
                                        </span>
                                    )}
                                </div>

                                {/* Catalog quick-add buttons in edit mode */}
                                {isEditing && (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingBottom: '6px', borderBottom: '1px dashed var(--border)' }}>
                                        {catalogAdditionals.length > 0 && (
                                            <div>
                                                <span style={{ fontSize: '10px', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                                                    Catálogo del negocio (clic para sumar/quitar):
                                                </span>
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                                                    {catalogAdditionals.map((catItem, idx) => {
                                                        const isSelected = editableServices.some(s => s.name.toLowerCase() === catItem.name.toLowerCase());
                                                        return (
                                                            <button
                                                                key={idx}
                                                                type="button"
                                                                onClick={() => handleToggleCatalogExtra(catItem)}
                                                                style={{
                                                                    padding: '4px 9px',
                                                                    borderRadius: '8px',
                                                                    border: isSelected ? '1px solid var(--primary-paddle)' : '1px solid var(--border)',
                                                                    background: isSelected ? 'rgba(0, 230, 118, 0.15)' : 'var(--bg-card)',
                                                                    color: isSelected ? 'var(--primary-paddle)' : 'var(--text-primary)',
                                                                    fontSize: '11px',
                                                                    fontWeight: isSelected ? '700' : '600',
                                                                    cursor: 'pointer',
                                                                    display: 'flex',
                                                                    alignItems: 'center',
                                                                    gap: '4px'
                                                                }}
                                                            >
                                                                <span>{catItem.icon || '✨'}</span>
                                                                <span>{isSelected ? '✓ ' : '+ '} {catItem.name}</span>
                                                                {catItem.price > 0 && (
                                                                    <span style={{ opacity: 0.85 }}>(${catItem.price.toLocaleString('es-AR')})</span>
                                                                )}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        {/* Add custom extra form toggle */}
                                        {!showAddCustomExtra ? (
                                            <div>
                                                <button
                                                    type="button"
                                                    onClick={() => setShowAddCustomExtra(true)}
                                                    style={{
                                                        padding: '4px 8px',
                                                        borderRadius: '6px',
                                                        border: '1px dashed var(--border)',
                                                        background: 'transparent',
                                                        color: 'var(--text-secondary)',
                                                        fontSize: '11px',
                                                        fontWeight: '600',
                                                        cursor: 'pointer',
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '4px'
                                                    }}
                                                >
                                                    <span>➕</span> Agregar adicional personalizado...
                                                </button>
                                            </div>
                                        ) : (
                                            <div style={{
                                                display: 'flex',
                                                gap: '6px',
                                                alignItems: 'center',
                                                padding: '8px',
                                                borderRadius: '8px',
                                                background: 'var(--bg-card)',
                                                border: '1px solid var(--border)'
                                            }}>
                                                <input
                                                    type="text"
                                                    value={customExtraName}
                                                    onChange={(e) => setCustomExtraName(e.target.value)}
                                                    placeholder="Nombre (ej. Hielo, Limpieza extra)"
                                                    style={{
                                                        flex: 2,
                                                        padding: '4px 8px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border)',
                                                        background: 'var(--bg-main)',
                                                        color: 'var(--text-primary)',
                                                        fontSize: '12px'
                                                    }}
                                                />
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flex: 1 }}>
                                                    <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>$</span>
                                                    <input
                                                        type="number"
                                                        value={customExtraPrice}
                                                        onChange={(e) => setCustomExtraPrice(e.target.value)}
                                                        placeholder="Precio"
                                                        min="0"
                                                        style={{
                                                            width: '100%',
                                                            padding: '4px 6px',
                                                            borderRadius: '6px',
                                                            border: '1px solid var(--border)',
                                                            background: 'var(--bg-main)',
                                                            color: 'var(--text-primary)',
                                                            fontSize: '12px',
                                                            textAlign: 'right'
                                                        }}
                                                    />
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={handleAddCustomExtra}
                                                    style={{
                                                        padding: '4px 10px',
                                                        borderRadius: '6px',
                                                        border: 'none',
                                                        background: 'var(--primary-paddle)',
                                                        color: 'white',
                                                        fontSize: '11px',
                                                        fontWeight: '700',
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    Añadir
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setShowAddCustomExtra(false);
                                                        setCustomExtraName('');
                                                        setCustomExtraPrice('');
                                                    }}
                                                    style={{
                                                        padding: '4px 8px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border)',
                                                        background: 'transparent',
                                                        color: 'var(--text-secondary)',
                                                        fontSize: '11px',
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    ✕
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* List of current extras */}
                                {editableServices.length > 0 ? (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        {editableServices.map((serviceItem, idx) => {
                                            const qty = Number(serviceItem.quantity || 1);
                                            const price = Number(serviceItem.price || 0);
                                            const subtotal = price * qty;

                                            return (
                                                <div
                                                    key={idx}
                                                    style={{
                                                        display: 'flex',
                                                        justifyContent: 'space-between',
                                                        alignItems: 'center',
                                                        padding: '7px 10px',
                                                        borderRadius: '8px',
                                                        background: 'var(--bg-card)',
                                                        border: '1px solid var(--border)',
                                                        fontSize: '12px',
                                                        gap: '6px'
                                                    }}
                                                >
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                        <span style={{ fontSize: '15px' }}>{serviceItem.icon || '✨'}</span>
                                                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                                                            <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>
                                                                {serviceItem.name} {qty > 1 && !isEditing ? `(x${qty})` : ''}
                                                            </span>
                                                            {price > 0 && isEditing && (
                                                                <span style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>
                                                                    ${price.toLocaleString('es-AR')} c/u
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                        {isEditing ? (
                                                            <>
                                                                {/* Quantity stepper */}
                                                                <div style={{
                                                                    display: 'flex',
                                                                    alignItems: 'center',
                                                                    background: 'var(--bg-main)',
                                                                    borderRadius: '6px',
                                                                    border: '1px solid var(--border)',
                                                                    overflow: 'hidden'
                                                                }}>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleQuantityChange(idx, -1)}
                                                                        style={{
                                                                            padding: '1px 6px',
                                                                            background: 'transparent',
                                                                            border: 'none',
                                                                            cursor: 'pointer',
                                                                            color: 'var(--text-primary)',
                                                                            fontWeight: '800',
                                                                            fontSize: '12px'
                                                                        }}
                                                                    >
                                                                        -
                                                                    </button>
                                                                    <span style={{
                                                                        padding: '0 4px',
                                                                        fontWeight: '800',
                                                                        fontSize: '11px',
                                                                        color: 'var(--text-primary)',
                                                                        minWidth: '18px',
                                                                        textAlign: 'center'
                                                                    }}>
                                                                        {qty}
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleQuantityChange(idx, 1)}
                                                                        style={{
                                                                            padding: '1px 6px',
                                                                            background: 'transparent',
                                                                            border: 'none',
                                                                            cursor: 'pointer',
                                                                            color: 'var(--text-primary)',
                                                                            fontWeight: '800',
                                                                            fontSize: '12px'
                                                                        }}
                                                                    >
                                                                        +
                                                                    </button>
                                                                </div>

                                                                {/* Editable unit price */}
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                                                                    <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>$</span>
                                                                    <input
                                                                        type="number"
                                                                        value={serviceItem.price}
                                                                        onChange={(e) => handleEditExtraPrice(idx, e.target.value)}
                                                                        min="0"
                                                                        style={{
                                                                            width: '65px',
                                                                            padding: '2px 4px',
                                                                            borderRadius: '4px',
                                                                            border: '1px solid var(--border)',
                                                                            fontSize: '12px',
                                                                            fontWeight: '700',
                                                                            textAlign: 'right',
                                                                            background: 'var(--bg-main)',
                                                                            color: 'var(--text-primary)'
                                                                        }}
                                                                    />
                                                                </div>

                                                                {/* Subtotal */}
                                                                <span style={{
                                                                    fontSize: '11px',
                                                                    fontWeight: '800',
                                                                    color: 'var(--primary-paddle)',
                                                                    minWidth: '55px',
                                                                    textAlign: 'right'
                                                                }}>
                                                                    =${subtotal.toLocaleString('es-AR')}
                                                                </span>

                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleRemoveExtra(idx)}
                                                                    style={{
                                                                        background: 'transparent',
                                                                        border: 'none',
                                                                        color: '#ff4444',
                                                                        fontSize: '13px',
                                                                        cursor: 'pointer',
                                                                        padding: '2px'
                                                                    }}
                                                                    title="Eliminar adicional"
                                                                >
                                                                    🗑️
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <span style={{
                                                                fontWeight: '700',
                                                                color: subtotal > 0 ? 'var(--primary-paddle)' : 'var(--text-secondary)',
                                                                fontSize: '12px'
                                                            }}>
                                                                {subtotal > 0
                                                                    ? `+$${subtotal.toLocaleString('es-AR')}`
                                                                    : 'Incluido'}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div style={{
                                        fontSize: '12px',
                                        color: 'var(--text-secondary)',
                                        fontStyle: 'italic',
                                        padding: '6px 0',
                                        textAlign: 'center'
                                    }}>
                                        Sin servicios adicionales contratados.
                                    </div>
                                )}
                            </div>

                            {/* NOTES & OBSERVATIONS */}
                            {(notes || isEditing) && (
                                <div style={{
                                    padding: '10px 12px',
                                    background: 'rgba(245, 158, 11, 0.08)',
                                    borderRadius: '12px',
                                    border: '1px solid rgba(245, 158, 11, 0.25)',
                                    fontSize: '12px'
                                }}>
                                    <span style={{ fontWeight: '700', color: '#D97706', display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '4px' }}>
                                        <span>📝</span> Observaciones & Requerimientos:
                                    </span>
                                    {isEditing ? (
                                        <textarea
                                            rows="2"
                                            value={editableNotes}
                                            onChange={(e) => setEditableNotes(e.target.value)}
                                            placeholder="Observaciones de la reserva (ej. Traen pelotero, decoraciones, etc.)..."
                                            style={{
                                                width: '100%',
                                                padding: '6px 10px',
                                                borderRadius: '8px',
                                                border: '1px solid var(--border)',
                                                background: 'var(--bg-card)',
                                                color: 'var(--text-primary)',
                                                fontSize: '12px',
                                                outline: 'none',
                                                resize: 'vertical'
                                            }}
                                        />
                                    ) : (
                                        <span style={{ color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: '1.4' }}>
                                            {editableNotes || notes}
                                        </span>
                                    )}
                                </div>
                            )}

                            {/* FINANCIAL SUMMARY & PAYMENT CONTROLS */}
                            <div style={{
                                padding: '14px 16px',
                                background: 'var(--bg-main)',
                                borderRadius: '14px',
                                border: '1px solid var(--border)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '12px'
                            }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <div>
                                        <label style={{ display: 'block', fontSize: '10px', color: 'var(--text-secondary)', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '2px' }}>
                                            Estado de Reserva
                                        </label>
                                        <div style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '5px',
                                            padding: '3px 8px',
                                            borderRadius: '6px',
                                            fontWeight: '800',
                                            fontSize: '12px',
                                            background: booking.status === 'confirmed' ? 'rgba(0, 230, 118, 0.15)' :
                                                (booking.status === 'deposit_paid' ? 'rgba(245, 158, 11, 0.15)' :
                                                    (booking.status === 'cancelled' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(255,255,255,0.06)')),
                                            color: booking.status === 'confirmed' ? '#00E676' :
                                                (booking.status === 'deposit_paid' ? '#F59E0B' :
                                                    (booking.status === 'cancelled' ? '#EF4444' : 'var(--text-primary)'))
                                        }}>
                                            <span>{booking.status === 'confirmed' ? '✓' : (booking.status === 'deposit_paid' ? '💳' : (booking.status === 'cancelled' ? '✕' : '⏳'))}</span>
                                            {getStatusLabel(booking.status)}
                                        </div>
                                    </div>

                                    <div style={{ textAlign: 'right' }}>
                                        <label style={{ display: 'block', fontSize: '10px', color: 'var(--text-secondary)', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '2px' }}>
                                            Total Alquiler
                                        </label>
                                        {isEditing ? (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                                                <span style={{ fontSize: '14px', fontWeight: '800', color: 'var(--text-primary)' }}>$</span>
                                                <input
                                                    type="number"
                                                    value={editablePrice}
                                                    onChange={(e) => setEditablePrice(e.target.value)}
                                                    style={{
                                                        width: '110px',
                                                        padding: '4px 8px',
                                                        borderRadius: '6px',
                                                        border: '1px solid var(--border)',
                                                        fontSize: '15px',
                                                        fontWeight: '800',
                                                        background: 'var(--bg-card)',
                                                        color: 'var(--text-primary)',
                                                        textAlign: 'right'
                                                    }}
                                                />
                                            </div>
                                        ) : (
                                            <div style={{ fontWeight: '900', color: 'var(--text-primary)', fontSize: '20px' }}>
                                                ${activePrice.toLocaleString('es-AR')}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Itemized Calculation Breakdown */}
                                <div style={{
                                    background: 'var(--bg-card)',
                                    padding: '10px 12px',
                                    borderRadius: '10px',
                                    border: '1px solid var(--border)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '5px',
                                    fontSize: '12px'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                                        <span>🏠 Alquiler Base ({editableGuests ? `${editableGuests} pers.` : 'Espacio'}{editableDuration ? ` • ${editableDuration} hs` : ''}):</span>
                                        <span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>${baseRentalPrice.toLocaleString('es-AR')}</span>
                                    </div>

                                    {durationDiscountAmount > 0 && (
                                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#00E676' }}>
                                            <span>⏱️ Descuento por Duración ({durationDiscountPct}%):</span>
                                            <span style={{ fontWeight: '700' }}>-${durationDiscountAmount.toLocaleString('es-AR')}</span>
                                        </div>
                                    )}

                                    {discountAmount > 0 && (
                                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#00E676' }}>
                                            <span>🏷️ Descuento Cupón {couponCode ? `("${couponCode}")` : ''}:</span>
                                            <span style={{ fontWeight: '700' }}>-${discountAmount.toLocaleString('es-AR')}</span>
                                        </div>
                                    )}

                                    {promoDiscountAmount > 0 && (
                                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#E91E63' }}>
                                            <span>📢 Descuento Promo{promoTitle ? ` ("${promoTitle}")` : ''}:</span>
                                            <span style={{ fontWeight: '700' }}>-${promoDiscountAmount.toLocaleString('es-AR')}</span>
                                        </div>
                                    )}

                                    {giftBenefit && (
                                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#38BDF8', fontSize: '11px' }}>
                                            <span>🎁 Beneficio de Cupón:</span>
                                            <span style={{ fontWeight: '700' }}>{giftBenefit}</span>
                                        </div>
                                    )}

                                    {editableServices.length > 0 && (
                                        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                                            <span>✨ Adicionales ({editableServices.length}):</span>
                                            <span style={{ fontWeight: '700', color: 'var(--primary-paddle)' }}>+${extrasSum.toLocaleString('es-AR')}</span>
                                        </div>
                                    )}

                                    <div style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        borderTop: '1px dashed var(--border)',
                                        paddingTop: '6px',
                                        marginTop: '2px',
                                        fontWeight: '800',
                                        fontSize: '13px'
                                    }}>
                                        <span>Total Presupuestado:</span>
                                        <span style={{ color: 'var(--text-primary)' }}>${activePrice.toLocaleString('es-AR')}</span>
                                    </div>
                                </div>

                                {/* Split Payment Cards: Seña vs Saldo al Ingresar */}
                                <div style={{
                                    display: 'grid',
                                    gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr',
                                    gap: '10px'
                                }}>
                                    {/* CARD 1: SEÑA */}
                                    <div style={{
                                        padding: '12px',
                                        borderRadius: '12px',
                                        background: booking.status === 'deposit_paid' || booking.status === 'confirmed' || booking.status === 'completed'
                                            ? 'rgba(0, 230, 118, 0.06)'
                                            : 'rgba(245, 158, 11, 0.08)',
                                        border: booking.status === 'deposit_paid' || booking.status === 'confirmed' || booking.status === 'completed'
                                            ? '1px solid rgba(0, 230, 118, 0.3)'
                                            : '1px solid rgba(245, 158, 11, 0.3)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        justifyContent: 'space-between',
                                        gap: '8px'
                                    }}>
                                        <div>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                                                <span style={{ fontSize: '11px', fontWeight: '700', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                                    💳 Seña (Garantía)
                                                </span>
                                                <span style={{
                                                    fontSize: '10px',
                                                    fontWeight: '800',
                                                    padding: '2px 6px',
                                                    borderRadius: '4px',
                                                    background: booking.status === 'deposit_paid' || booking.status === 'confirmed' || booking.status === 'completed'
                                                        ? 'rgba(0, 230, 118, 0.2)'
                                                        : 'rgba(245, 158, 11, 0.2)',
                                                    color: booking.status === 'deposit_paid' || booking.status === 'confirmed' || booking.status === 'completed'
                                                        ? '#00E676'
                                                        : '#F59E0B'
                                                }}>
                                                    {booking.status === 'deposit_paid' || booking.status === 'confirmed' || booking.status === 'completed'
                                                        ? '✓ Seña Cobrada'
                                                        : '⏳ Pendiente'}
                                                </span>
                                            </div>

                                            {isEditing ? (
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '3px', marginTop: '4px' }}>
                                                    <span style={{ fontSize: '13px', fontWeight: '700', color: 'var(--text-primary)' }}>$</span>
                                                    <input
                                                        type="number"
                                                        value={editableDeposit}
                                                        onChange={(e) => setEditableDeposit(e.target.value)}
                                                        style={{
                                                            width: '100%',
                                                            padding: '4px 6px',
                                                            borderRadius: '6px',
                                                            border: '1px solid var(--border)',
                                                            fontSize: '14px',
                                                            fontWeight: '800',
                                                            background: 'var(--bg-card)',
                                                            color: 'var(--text-primary)'
                                                        }}
                                                    />
                                                </div>
                                            ) : (
                                                <div style={{ fontSize: '18px', fontWeight: '900', color: 'var(--text-primary)' }}>
                                                    ${activeDeposit.toLocaleString('es-AR')}
                                                </div>
                                            )}
                                            <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginTop: '2px' }}>
                                                Monto para reservar la fecha en agenda
                                            </span>
                                        </div>

                                        {booking.status === 'pending' && !isEditing && (
                                            <button
                                                type="button"
                                                onClick={() => onAction('confirm_deposit', { depositAmount: activeDeposit })}
                                                style={{
                                                    width: '100%',
                                                    padding: '7px 8px',
                                                    borderRadius: '8px',
                                                    border: 'none',
                                                    background: '#F59E0B',
                                                    color: 'white',
                                                    fontSize: '11px',
                                                    fontWeight: '700',
                                                    cursor: 'pointer',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    gap: '4px',
                                                    transition: 'all 0.2s',
                                                    boxShadow: '0 2px 6px rgba(245, 158, 11, 0.3)'
                                                }}
                                            >
                                                <span>💳</span> Marcar Seña Cobrada
                                            </button>
                                        )}
                                    </div>

                                    {/* CARD 2: SALDO AL INGRESAR */}
                                    <div style={{
                                        padding: '12px',
                                        borderRadius: '12px',
                                        background: ((booking.status === 'confirmed' || rentalPayments.length > 0) && rentalBalance === 0) || booking.status === 'completed'
                                            ? 'rgba(0, 230, 118, 0.06)'
                                            : 'rgba(239, 68, 68, 0.06)',
                                        border: ((booking.status === 'confirmed' || rentalPayments.length > 0) && rentalBalance === 0) || booking.status === 'completed'
                                            ? '1px solid rgba(0, 230, 118, 0.3)'
                                            : '1px solid rgba(239, 68, 68, 0.25)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        justifyContent: 'space-between',
                                        gap: '8px'
                                    }}>
                                        <div>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                                                <span style={{ fontSize: '11px', fontWeight: '700', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                                    💵 Saldo al Ingresar
                                                </span>
                                                <span style={{
                                                    fontSize: '10px',
                                                    fontWeight: '800',
                                                    padding: '2px 6px',
                                                    borderRadius: '4px',
                                                    background: ((booking.status === 'confirmed' || rentalPayments.length > 0) && rentalBalance === 0) || booking.status === 'completed'
                                                        ? 'rgba(0, 230, 118, 0.2)'
                                                        : 'rgba(239, 68, 68, 0.15)',
                                                    color: ((booking.status === 'confirmed' || rentalPayments.length > 0) && rentalBalance === 0) || booking.status === 'completed'
                                                        ? '#00E676'
                                                        : '#E11D48'
                                                }}>
                                                    {((booking.status === 'confirmed' || rentalPayments.length > 0) && rentalBalance === 0) || booking.status === 'completed'
                                                        ? '✓ Liquidado'
                                                        : 'A cobrar el día del evento'}
                                                </span>
                                            </div>

                                            <div style={{
                                                fontSize: '18px',
                                                fontWeight: '900',
                                                color: ((booking.status === 'confirmed' || rentalPayments.length > 0) && rentalBalance === 0) || booking.status === 'completed'
                                                    ? '#00E676'
                                                    : '#E11D48'
                                            }}>
                                                {((booking.status === 'confirmed' || rentalPayments.length > 0) && rentalBalance === 0) || booking.status === 'completed'
                                                    ? '$0'
                                                    : `$${rentalBalance.toLocaleString('es-AR')}`}
                                            </div>
                                            <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginTop: '2px' }}>
                                                A cobrar al recibir al cliente al quincho/salón
                                            </span>
                                        </div>

                                        <div style={{ fontSize: '10px', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                                            💡 Pago en mano o transferencia al momento del check-in.
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Payments the business agreed with the client */}
                            <RentalPaymentsCard
                                payments={rentalPayments}
                                total={activePrice}
                                onSave={saveRentalPayments}
                            />

                            {/* TIMELINE / HISTORY */}
                            <div style={{
                                padding: '8px 12px',
                                background: 'rgba(0,0,0,0.01)',
                                borderRadius: '12px',
                                fontSize: '11px',
                                border: '1px dashed var(--border)'
                            }}>
                                <div style={{ fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '6px', textTransform: 'uppercase', fontSize: '9px', letterSpacing: '0.5px' }}>
                                    Historial de la Reserva
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    <div style={{ borderLeft: '2px solid var(--primary-paddle)', paddingLeft: '8px', marginBottom: '2px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1px' }}>
                                            <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>Reserva Creada</span>
                                            <span style={{ color: 'var(--text-secondary)', fontSize: '9px' }}>
                                                {booking.created_at ? formatHistoryTime(booking.created_at) :
                                                    (booking.history?.find(h => h.action === 'creation')?.timestamp ?
                                                        formatHistoryTime(booking.history.find(h => h.action === 'creation').timestamp) : '-')}
                                            </span>
                                        </div>
                                    </div>

                                    {booking.history && booking.history.filter(h => h.action !== 'creation').map((log, idx) => (
                                        <div key={idx} style={{ borderLeft: '2px solid var(--border)', paddingLeft: '8px', marginBottom: '2px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1px' }}>
                                                <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>
                                                    {log.label === 'Turno Confirmado' ? 'Reserva Confirmada' : (log.label === 'Turno Cancelado' ? 'Reserva Cancelada' : log.label)}
                                                </span>
                                                <span style={{ color: 'var(--text-secondary)', fontSize: '9px' }}>
                                                    {log.by ? `${log.by} · ` : ''}{formatHistoryTime(log.timestamp)}
                                                </span>
                                            </div>
                                            {log.reason && (
                                                <div style={{ color: '#ff4444', fontStyle: 'italic', fontSize: '10px' }}>
                                                    Motivo: {log.reason}
                                                </div>
                                            )}
                                        </div>
                                    ))}

                                    {(!booking.history || booking.history.length === 0) && (
                                        <>
                                            {booking.confirmed_at && (
                                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                                    <span style={{ color: 'var(--text-secondary)' }}>Confirmado:</span>
                                                    <span style={{ color: '#00E676', fontWeight: '500' }}>
                                                        {formatHistoryTime(booking.confirmed_at)}
                                                    </span>
                                                </div>
                                            )}
                                            {booking.cancelled_at && (
                                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                                    <span style={{ color: 'var(--text-secondary)' }}>Cancelado:</span>
                                                    <span style={{ color: '#ff4444', fontWeight: '500' }}>
                                                        {formatHistoryTime(booking.cancelled_at)}
                                                    </span>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>

                            {/* BOTTOM ACTION BUTTONS FOR RENTALS */}
                            {hasPrimaryAction && (
                            <div className={isMobile ? 'booking-action-bar--mobile' : undefined} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px', ...actionBarStyle }}>
                                {(booking.status === 'pending' || booking.status === 'deposit_paid') && (
                                    <button
                                        onClick={() => booking.status === 'pending' && onAction('confirm_deposit', { depositAmount: activeDeposit })}
                                        disabled={booking.status === 'deposit_paid'}
                                        style={{
                                            padding: '11px 14px',
                                            borderRadius: '12px',
                                            border: booking.status === 'deposit_paid' ? '1px solid var(--border)' : 'none',
                                            background: booking.status === 'deposit_paid' ? 'rgba(0,0,0,0.06)' : '#F59E0B',
                                            color: booking.status === 'deposit_paid' ? 'var(--text-muted)' : 'white',
                                            fontWeight: '700',
                                            cursor: booking.status === 'deposit_paid' ? 'not-allowed' : 'pointer',
                                            opacity: booking.status === 'deposit_paid' ? 0.6 : 1,
                                            fontSize: '13px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px'
                                        }}
                                    >
                                        {booking.status === 'deposit_paid' ? '✓ Seña Registrada' : '💳 Confirmar Seña'}
                                    </button>
                                )}

                                {(booking.status === 'pending' || booking.status === 'deposit_paid') && (
                                    <button
                                        onClick={() => onAction('confirm_booking')}
                                        style={{
                                            padding: '11px 14px',
                                            borderRadius: '12px',
                                            border: 'none',
                                            background: 'var(--primary-paddle, #10B981)',
                                            color: 'white',
                                            fontWeight: '700',
                                            cursor: 'pointer',
                                            fontSize: '13px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px'
                                        }}
                                    >
                                        ✓ Confirmar Reserva
                                    </button>
                                )}

                                {(booking.status === 'confirmed' || booking.status === 'attended') && (
                                    <button
                                        onClick={() => onAction('complete_booking')}
                                        style={{
                                            gridColumn: 'span 2',
                                            padding: '11px 14px',
                                            borderRadius: '12px',
                                            border: 'none',
                                            background: 'var(--primary-paddle, #10B981)',
                                            color: 'white',
                                            fontWeight: '700',
                                            cursor: 'pointer',
                                            fontSize: '14px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px'
                                        }}
                                    >
                                        <span>✓</span> Finalizar Alquiler / Check-out
                                    </button>
                                )}

                            </div>
                            )}
                            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px', paddingBottom: isMobile ? 'calc(20px + env(safe-area-inset-bottom, 0px))' : 0 }}>
                                {booking.status !== 'cancelled' && booking.status !== 'completed' && (
                                    <button
                                        onClick={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            onAction('cancel');
                                        }}
                                        style={{
                                            gridColumn: 'span 2',
                                            padding: '10px 14px',
                                            borderRadius: '12px',
                                            border: 'none',
                                            background: '#ff4444',
                                            color: 'white',
                                            fontWeight: '700',
                                            cursor: 'pointer',
                                            marginTop: '2px',
                                            fontSize: '13px'
                                        }}
                                    >
                                        Cancelar Reserva
                                    </button>
                                )}

                                {booking.status === 'completed' && (
                                    <div style={{
                                        gridColumn: 'span 2',
                                        padding: '10px 14px',
                                        borderRadius: '12px',
                                        background: 'rgba(0, 230, 118, 0.1)',
                                        border: '1px solid rgba(0, 230, 118, 0.3)',
                                        color: '#00E676',
                                        fontWeight: '800',
                                        textAlign: 'center',
                                        fontSize: '13px'
                                    }}>
                                        ✓ Alquiler Finalizado con Éxito
                                    </div>
                                )}
                            </div>
                        </>
                    ) : (
                        /* SPORTS COURT UI (Padel, Fútbol, etc.) */
                        <>
                            {/* Top Grid: Date + Court + Duration */}
                            <div style={{
                                display: 'grid',
                                gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                                gap: '8px',
                                padding: '10px 14px',
                                background: 'var(--bg-main)',
                                borderRadius: '12px',
                                border: '1px solid var(--border)'
                            }}>
                                <div>
                                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-secondary)', marginBottom: '2px', fontWeight: '600' }}>
                                        📅 Fecha y Horario
                                    </label>
                                    {isEditing ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                            <DatePicker aria-label="Día del turno" title="Día del turno" value={editableDate} onChange={setEditableDate} />
                                            <TimePicker aria-label="Horario del turno" title="Horario del turno" value={editableTime} onChange={setEditableTime} />
                                        </div>
                                    ) : (
                                        <div style={{ fontWeight: '700', color: 'var(--text-primary)', fontSize: isMobile ? '13px' : '14px' }}>
                                            {formatDisplayDate(booking.date)} {booking.time && booking.time !== '00:00' && booking.time !== '00:00:00' ? `• ${booking.time} hs` : ''}
                                        </div>
                                    )}
                                </div>

                                <div>
                                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-secondary)', marginBottom: '2px', fontWeight: '600' }}>
                                        {isPadel ? '🎾 Cancha de Pádel' : isFutbol ? '⚽ Cancha de Fútbol' : '💼 Servicio'}
                                    </label>
                                    {isEditing && resourceOptions.length > 0 ? (
                                        <Select
                                            aria-label={court ? 'Cancha' : 'Servicio'}
                                            title={court ? 'Cancha' : 'Servicio'}
                                            value={editableResourceId}
                                            onChange={setEditableResourceId}
                                            options={[
                                                ...(!resourceOptions.some(r => String(r.id) === editableResourceId) ? [{ value: editableResourceId, label: resourceName }] : []),
                                                ...resourceOptions.map(r => ({ value: String(r.id), label: r.name }))
                                            ]}
                                        />
                                    ) : (
                                        <div style={{ fontWeight: '800', color: 'var(--primary-paddle)', fontSize: isMobile ? '13px' : '14px' }}>
                                            {resourceName}
                                        </div>
                                    )}
                                    {isEditing && specialistOptions.length > 0 ? (
                                        <Select
                                            aria-label="Profesional"
                                            title="Profesional"
                                            value={editableSpecialistId}
                                            onChange={setEditableSpecialistId}
                                            style={{ marginTop: '6px' }}
                                            options={[
                                                { value: '', label: 'Sin profesional asignado' },
                                                ...specialistOptions.map(sp => ({ value: String(sp.id), label: sp.name }))
                                            ]}
                                        />
                                    ) : specialist && (
                                        <div style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                            👤 {specialist.name}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Customer Info Card + Direct WhatsApp Hub */}
                            <div style={{
                                padding: '12px 14px',
                                background: 'var(--bg-main)',
                                borderRadius: '12px',
                                border: '1px solid var(--border)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '10px'
                            }}>
                                <div>
                                    <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-secondary)', marginBottom: '2px', fontWeight: '600' }}>👤 Cliente</label>
                                    {isEditing ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                                            <input type="text" aria-label="Nombre del cliente" placeholder="Nombre" value={editableCustomerName} onChange={(e) => setEditableCustomerName(e.target.value)} style={turnInputStyle} />
                                            <input type="tel" inputMode="tel" aria-label="Teléfono del cliente" placeholder="Teléfono" value={editablePhone} onChange={(e) => setEditablePhone(e.target.value)} style={turnInputStyle} />
                                            <input type="email" aria-label="Email del cliente" placeholder="Email (opcional)" value={editableEmail} onChange={(e) => setEditableEmail(e.target.value)} style={turnInputStyle} />
                                        </div>
                                    ) : (<>
                                    <div style={{ fontWeight: '800', color: 'var(--text-primary)', fontSize: '16px' }}>{booking.customer_name || booking.customerName || '-'}</div>
                                    
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px', fontSize: '13px', color: 'var(--text-secondary)' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <span>📱</span>
                                            <span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{phone || '-'}</span>
                                        </div>
                                        {email && (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
                                                <span>📧</span>
                                                <span>{email}</span>
                                            </div>
                                        )}
                                    </div>
                                    </>)}
                                </div>

                                {cleanPhone && (
                                    <div style={{
                                        display: 'grid',
                                        gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                                        gap: '8px',
                                        paddingTop: '8px',
                                        borderTop: '1px dashed var(--border)'
                                    }}>
                                        <button
                                            type="button"
                                            onClick={() => handleSendWhatsapp('direct')}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                gap: '6px',
                                                padding: '8px 12px',
                                                borderRadius: '10px',
                                                border: '1px solid #25D366',
                                                background: 'rgba(37, 211, 102, 0.12)',
                                                color: '#25D366',
                                                fontSize: '13px',
                                                fontWeight: '700',
                                                cursor: 'pointer',
                                                transition: 'all 0.2s',
                                                whiteSpace: 'nowrap'
                                            }}
                                            title="Abrir WhatsApp directo con el cliente"
                                        >
                                            <span>📲</span> Abrir WhatsApp
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => setShowWhatsappMenu(!showWhatsappMenu)}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                gap: '6px',
                                                padding: '8px 12px',
                                                borderRadius: '10px',
                                                border: '1px solid var(--border)',
                                                background: showWhatsappMenu ? 'var(--primary-paddle)' : 'var(--bg-card)',
                                                color: showWhatsappMenu ? 'white' : 'var(--text-primary)',
                                                fontSize: '13px',
                                                fontWeight: '700',
                                                cursor: 'pointer',
                                                transition: 'all 0.2s',
                                                whiteSpace: 'nowrap'
                                            }}
                                            title="Ver opciones de mensajes automáticos"
                                        >
                                            <span>💬 Mensajes</span>
                                            <span style={{ fontSize: '10px' }}>{showWhatsappMenu ? '▲' : '▼'}</span>
                                        </button>
                                    </div>
                                )}

                                {/* WhatsApp Presets Expandable Panel */}
                                {cleanPhone && showWhatsappMenu && (
                                    <div id="booking-whatsapp-menu" style={{
                                        marginTop: '4px',
                                        padding: '10px 12px',
                                        background: 'var(--bg-card)',
                                        borderRadius: '10px',
                                        border: '1px solid rgba(37, 211, 102, 0.3)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '8px'
                                    }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <span style={{ fontSize: '11px', fontWeight: '700', color: '#25D366', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                                                🚀 Mensajes para el cliente:
                                            </span>
                                            <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                                                Tocá para enviar o ✏️ para editar antes
                                            </span>
                                        </div>

                                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '6px' }}>
                                            {WHATSAPP_MESSAGE_TYPES.map(type => (
                                                <div key={type.id} style={{ display: 'flex', gap: '4px' }}>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleSendWhatsapp(type.id)}
                                                        style={{
                                                            flex: 1,
                                                            padding: isMobile ? '10px 12px' : '7px 10px',
                                                            borderRadius: '6px',
                                                            border: '1px solid var(--border)',
                                                            background: 'var(--bg-main)',
                                                            color: 'var(--text-primary)',
                                                            fontSize: isMobile ? '13px' : '11px',
                                                            fontWeight: '600',
                                                            cursor: 'pointer',
                                                            textAlign: 'left'
                                                        }}
                                                    >
                                                        {type.icon} <strong>{type.label}</strong>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenPreview(type.id, type.label)}
                                                        style={{
                                                            padding: isMobile ? '10px 12px' : '7px 8px',
                                                            borderRadius: '6px',
                                                            border: '1px solid var(--border)',
                                                            background: 'var(--bg-main)',
                                                            fontSize: isMobile ? '13px' : '11px',
                                                            cursor: 'pointer'
                                                        }}
                                                        title="Editar antes de enviar"
                                                        aria-label={`Editar ${type.label} antes de enviar`}
                                                    >
                                                        ✏️
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Services / Adicionales */}
                            <div style={{
                                padding: '10px 14px',
                                background: 'var(--bg-main)',
                                borderRadius: '12px',
                                border: '1px solid var(--border)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '8px'
                            }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <label style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                                        ✨ Adicionales ({editableServices.length}):
                                    </label>
                                    {usesCash && !isEditing && bookingCash.products.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => setIsEditing(true)}
                                            style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-secondary)', fontSize: '11px', fontWeight: '700', cursor: 'pointer' }}
                                        >
                                            + Sumar artículos
                                        </button>
                                    )}
                                </div>

                                {/* Courts: add cash register articles (stock is discounted when the booking is charged) */}
                                {usesCash && isEditing && catalogAdditionals.length > 0 && (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', paddingBottom: '6px', borderBottom: '1px dashed var(--border)' }}>
                                        {catalogAdditionals.map(catItem => (
                                            <button
                                                key={catItem.id}
                                                type="button"
                                                onClick={() => handleToggleCatalogExtra(catItem)}
                                                style={{
                                                    padding: '6px 10px',
                                                    borderRadius: '8px',
                                                    border: '1px solid var(--border)',
                                                    background: 'var(--bg-card)',
                                                    color: 'var(--text-primary)',
                                                    fontSize: '12px',
                                                    fontWeight: '600',
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                + {catItem.name}{catItem.price > 0 ? ` ($${catItem.price.toLocaleString('es-AR')})` : ''}
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {editableServices.length > 0 ? (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                        {editableServices.map((serviceItem, idx) => (
                                            <div
                                                key={idx}
                                                style={{
                                                    display: 'flex',
                                                    justifyContent: 'space-between',
                                                    alignItems: 'center',
                                                    gap: '8px',
                                                    padding: '6px 10px',
                                                    borderRadius: '8px',
                                                    background: 'var(--bg-card)',
                                                    border: '1px solid var(--border)',
                                                    fontSize: '12px'
                                                }}
                                            >
                                                <span style={{ fontWeight: '600', color: 'var(--text-primary)', minWidth: 0 }}>
                                                    ✓ {Number(serviceItem.quantity) > 1 ? `${serviceItem.quantity}x ` : ''}{serviceItem.name}
                                                </span>
                                                {usesCash && isEditing ? (
                                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                                        <button type="button" onClick={() => handleQuantityChange(idx, -1)} aria-label={`Quitar ${serviceItem.name}`} style={{ width: '28px', height: '28px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)', fontWeight: '800', cursor: 'pointer' }}>−</button>
                                                        <button type="button" onClick={() => handleQuantityChange(idx, 1)} aria-label={`Sumar ${serviceItem.name}`} style={{ width: '28px', height: '28px', borderRadius: '6px', border: '1px solid var(--border)', background: 'var(--bg-main)', color: 'var(--text-primary)', fontWeight: '800', cursor: 'pointer' }}>+</button>
                                                    </span>
                                                ) : (
                                                    <span style={{ fontWeight: '700', color: 'var(--primary-paddle)', flexShrink: 0 }}>
                                                        {serviceItem.price > 0 ? `+$${(Number(serviceItem.price) * (Number(serviceItem.quantity) || 1)).toLocaleString('es-AR')}` : 'Incluido'}
                                                    </span>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                                        Sin adicionales contratados.
                                    </div>
                                )}
                            </div>

                            <HomeVisitCard booking={booking} businessName={biz?.name} />

                            {/* Notes */}
                            {(notes || isEditing) && (
                                <div style={{
                                    padding: '10px 12px',
                                    background: 'rgba(245, 158, 11, 0.08)',
                                    borderRadius: '10px',
                                    border: '1px solid rgba(245, 158, 11, 0.25)',
                                    fontSize: '12px'
                                }}>
                                    <span style={{ fontWeight: '700', color: '#D97706', display: 'block', marginBottom: '4px' }}>
                                        📝 Notas / Observaciones:
                                    </span>
                                    {isEditing ? (
                                        <textarea
                                            rows="2"
                                            value={editableNotes}
                                            onChange={(e) => setEditableNotes(e.target.value)}
                                            placeholder="Observaciones de la reserva..."
                                            style={{
                                                width: '100%',
                                                padding: '6px 10px',
                                                borderRadius: '8px',
                                                border: '1px solid var(--border)',
                                                background: 'var(--bg-card)',
                                                color: 'var(--text-primary)',
                                                fontSize: '12px',
                                                outline: 'none',
                                                resize: 'vertical'
                                            }}
                                        />
                                    ) : (
                                        <span style={{ color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: '1.4' }}>
                                            {editableNotes || notes}
                                        </span>
                                    )}
                                </div>
                            )}

                            {/* Dynamic Payment Breakdown Card */}
                            <div style={{
                                padding: '12px 14px',
                                background: 'var(--bg-main)',
                                borderRadius: '12px',
                                border: '1px solid var(--border)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '10px'
                            }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <div>
                                        <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-secondary)', marginBottom: '2px', fontWeight: '600' }}>Estado del Turno</label>
                                        <div style={{
                                            fontWeight: '800',
                                            color: booking.status === 'confirmed' ? '#00E676' :
                                                (booking.status === 'cancelled' ? '#ff4444' :
                                                    (booking.status === 'deposit_paid' ? '#F59E0B' : 'var(--text-primary)')),
                                            textTransform: 'uppercase',
                                            fontSize: '12px',
                                            letterSpacing: '0.3px'
                                        }}>
                                            {getStatusLabel(booking.status)}
                                        </div>
                                    </div>

                                    <div style={{ textAlign: 'right' }}>
                                        <label style={{ display: 'block', fontSize: '11px', color: 'var(--text-secondary)', marginBottom: '2px', fontWeight: '600' }}>Precio Total</label>
                                        {isEditing ? (
                                            <input type="number" inputMode="numeric" min="0" aria-label="Precio total" value={editablePrice} onChange={(e) => setEditablePrice(Math.max(0, Number(e.target.value) || 0))} style={{ ...turnInputStyle, width: '120px', textAlign: 'right' }} />
                                        ) : (
                                            <div style={{ fontWeight: '800', color: 'var(--text-primary)', fontSize: '18px' }}>
                                                ${activePrice.toLocaleString('es-AR')}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div style={{
                                    background: 'var(--bg-card)',
                                    padding: '10px 12px',
                                    borderRadius: '10px',
                                    border: '1px solid var(--border)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '4px',
                                    fontSize: '12px'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                                        <span>{isPadel || isFutbol ? 'Alquiler cancha:' : 'Servicio:'}</span>
                                        <span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>${baseRentalPrice.toLocaleString('es-AR')}</span>
                                    </div>
                                    {discountAmount > 0 && (
                                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#00E676' }}>
                                            <span>🏷️ Descuento Cupón {couponCode ? `("${couponCode}")` : ''}:</span>
                                            <span style={{ fontWeight: '700' }}>-${discountAmount.toLocaleString('es-AR')}</span>
                                        </div>
                                    )}
                                    {promoDiscountAmount > 0 && (
                                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#E91E63' }}>
                                            <span>📢 Descuento Promo{promoTitle ? ` ("${promoTitle}")` : ''}:</span>
                                            <span style={{ fontWeight: '700' }}>-${promoDiscountAmount.toLocaleString('es-AR')}</span>
                                        </div>
                                    )}
                                    {editableServices.length > 0 && (
                                        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                                            <span>+ Adicionales ({editableServices.length}):</span>
                                            <span style={{ fontWeight: '700', color: 'var(--primary-paddle)' }}>+${extrasSum.toLocaleString('es-AR')}</span>
                                        </div>
                                    )}
                                    <div style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        borderTop: '1px dashed var(--border)',
                                        paddingTop: '5px',
                                        marginTop: '3px',
                                        fontWeight: '800',
                                        fontSize: '13px'
                                    }}>
                                        <span>Total:</span>
                                        <span style={{ color: 'var(--text-primary)' }}>${activePrice.toLocaleString('es-AR')}</span>
                                    </div>
                                </div>

                                <div style={{
                                    paddingTop: '6px',
                                    display: 'grid',
                                    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
                                    gap: '8px',
                                    fontSize: '12px'
                                }}>
                                    <div>
                                        <span style={{ color: 'var(--text-secondary)', fontSize: '11px', display: 'block', marginBottom: '2px' }}>Seña:</span>
                                        {isEditing ? (
                                            <input type="number" inputMode="numeric" min="0" aria-label="Seña" value={editableDeposit} onChange={(e) => setEditableDeposit(Math.max(0, Number(e.target.value) || 0))} style={{ ...turnInputStyle, width: '120px' }} />
                                        ) : (
                                            <span style={{ fontWeight: '700', color: booking.status === 'deposit_paid' || booking.status === 'confirmed' ? '#F59E0B' : 'var(--text-primary)' }}>
                                                ${activeDeposit.toLocaleString('es-AR')}
                                            </span>
                                        )}
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                        <span style={{ color: 'var(--text-secondary)', fontSize: '11px', display: 'block', marginBottom: '2px' }}>Saldo a Cobrar:</span>
                                        {usesCash && bookingCash.canCharge ? (
                                            <span style={{ fontWeight: '700', color: sportPending > 0 ? '#E11D48' : 'var(--primary-paddle)' }}>
                                                {sportPending > 0 ? `$${sportPending.toLocaleString('es-AR')}` : '$0 (Pagado)'}
                                            </span>
                                        ) : (
                                            <span style={{ fontWeight: '700', color: booking.status === 'confirmed' ? '#00E676' : '#E11D48' }}>
                                                {booking.status === 'confirmed' || booking.status === 'completed' ? '$0 (Pagado Total)' : `$${pendingBalance.toLocaleString('es-AR')}`}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {usesCash && bookingCash.canCharge && booking.status !== 'cancelled' && (
                                <BookingCashCharge
                                    businessId={biz.id}
                                    bookingId={booking.id}
                                    description={`Turno ${resourceName} · ${formatDisplayDate(booking.date)}${booking.time ? ` ${String(booking.time).slice(0, 5)} hs` : ''} · ${booking.customer_name || booking.customerName || 'Cliente'}`}
                                    total={activePrice}
                                    priorPaid={sportPriorPaid}
                                    priorPaidLabel={depositPaid && !depositInCash ? (rentalPaid > 0 ? 'seña y pagos' : 'seña') : 'pagos'}
                                    services={editableServices}
                                    cash={bookingCash}
                                    disabled={isEditing}
                                    onGoToCashRegister={onGoToCashRegister}
                                    onCharged={handleCashCharged}
                                    showToast={showToast}
                                    deposit={{
                                        active: depositMode,
                                        amount: activeDeposit,
                                        // Deposits marked as paid before the register existed can still be registered
                                        canRegister: depositPaid && !depositInCash && activeDeposit > 0,
                                        needsConfirm: booking.status === 'pending',
                                        description: `Seña · ${booking.customer_name || booking.customerName || 'Cliente'} · ${formatDisplayDate(booking.date)}${booking.time ? ` ${String(booking.time).slice(0, 5)} hs` : ''}`,
                                        onStart: () => setDepositMode(true),
                                        onCancel: () => setDepositMode(false),
                                        onCharged: handleDepositCharged,
                                        onConfirmWithoutCash: handleConfirmDepositWithoutCash
                                    }}
                                />
                            )}

                            {/* Shift History */}
                            <div style={{
                                padding: '8px 12px',
                                background: 'rgba(0,0,0,0.01)',
                                borderRadius: '12px',
                                fontSize: '11px',
                                border: '1px dashed var(--border)'
                            }}>
                                <div style={{ fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '6px', textTransform: 'uppercase', fontSize: '9px', letterSpacing: '0.5px' }}>Historial del Turno</div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    <div style={{ borderLeft: '2px solid var(--primary-paddle)', paddingLeft: '8px', marginBottom: '2px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1px' }}>
                                            <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>Turno Creado</span>
                                            <span style={{ color: 'var(--text-secondary)', fontSize: '9px' }}>
                                                {booking.created_at ? formatHistoryTime(booking.created_at) :
                                                    (booking.history?.find(h => h.action === 'creation')?.timestamp ?
                                                        formatHistoryTime(booking.history.find(h => h.action === 'creation').timestamp) : '-')}
                                            </span>
                                        </div>
                                    </div>

                                    {booking.history && booking.history.filter(h => h.action !== 'creation').map((log, idx) => (
                                        <div key={idx} style={{ borderLeft: '2px solid var(--border)', paddingLeft: '8px', marginBottom: '2px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1px' }}>
                                                <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>{log.label}</span>
                                                <span style={{ color: 'var(--text-secondary)', fontSize: '9px' }}>
                                                    {log.by ? `${log.by} · ` : ''}{formatHistoryTime(log.timestamp)}
                                                </span>
                                            </div>
                                            {log.reason && (
                                                <div style={{ color: '#ff4444', fontStyle: 'italic', fontSize: '10px' }}>
                                                    Motivo: {log.reason}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Action Buttons Grid for Sports */}
                            {hasPrimaryAction && (
                            <div className={isMobile ? 'booking-action-bar--mobile' : undefined} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px', ...actionBarStyle }}>
                                {(booking.status === 'pending' || booking.status === 'deposit_paid') && (
                                    <button
                                        onClick={() => {
                                            if (booking.status !== 'pending') return;
                                            // Courts with a cash register: the deposit is charged in the register first
                                            if (usesCash && bookingCash.canCharge && !bookingCash.error) {
                                                setDepositMode(true);
                                                document.getElementById('booking-cash-charge')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                            } else {
                                                onAction('confirm_deposit', { depositAmount: activeDeposit });
                                            }
                                        }}
                                        disabled={booking.status === 'deposit_paid'}
                                        style={{
                                            padding: '10px 14px',
                                            borderRadius: '12px',
                                            border: booking.status === 'deposit_paid' ? '1px solid var(--border)' : 'none',
                                            background: booking.status === 'deposit_paid' ? 'rgba(0,0,0,0.06)' : '#F59E0B',
                                            color: booking.status === 'deposit_paid' ? 'var(--text-muted)' : 'white',
                                            fontWeight: '700',
                                            cursor: booking.status === 'deposit_paid' ? 'not-allowed' : 'pointer',
                                            opacity: booking.status === 'deposit_paid' ? 0.6 : 1,
                                            fontSize: '14px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '4px'
                                        }}
                                    >
                                        {booking.status === 'deposit_paid' ? '✓ Seña Confirmada' : 'Confirmar Seña'}
                                    </button>
                                )}
                                {(booking.status === 'pending' || booking.status === 'deposit_paid') && (
                                    <button
                                        onClick={() => onAction('confirm_booking')}
                                        disabled={booking.status === 'pending'}
                                        style={{
                                            padding: '10px 14px',
                                            borderRadius: '12px',
                                            border: booking.status === 'pending' ? '1px solid var(--border)' : 'none',
                                            background: booking.status === 'pending' ? 'rgba(0,0,0,0.06)' : 'var(--primary-paddle, #10B981)',
                                            color: booking.status === 'pending' ? 'var(--text-muted)' : 'white',
                                            fontWeight: '700',
                                            cursor: booking.status === 'pending' ? 'not-allowed' : 'pointer',
                                            opacity: booking.status === 'pending' ? 0.6 : 1,
                                            fontSize: '14px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '4px'
                                        }}
                                    >
                                        Confirmar Turno
                                    </button>
                                )}
                                {(booking.status === 'confirmed' || booking.status === 'attended') && (
                                    <button
                                        onClick={() => onAction('complete_booking')}
                                        style={{
                                            gridColumn: 'span 2',
                                            padding: '10px 14px',
                                            borderRadius: '12px',
                                            border: 'none',
                                            background: 'var(--primary-paddle, #10B981)',
                                            color: 'white',
                                            fontWeight: '700',
                                            cursor: 'pointer',
                                            fontSize: '14px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            gap: '6px'
                                        }}
                                    >
                                        <span>✓</span> Finalizar Turno
                                    </button>
                                )}
                            </div>
                            )}
                            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '8px', paddingBottom: isMobile ? 'calc(20px + env(safe-area-inset-bottom, 0px))' : 0 }}>
                                {booking.status !== 'cancelled' && booking.status !== 'completed' && (
                                    <button
                                        onClick={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            onAction('cancel');
                                        }}
                                        style={{
                                            gridColumn: 'span 2',
                                            padding: '10px 14px',
                                            borderRadius: '12px',
                                            border: 'none',
                                            background: '#ff4444',
                                            color: 'white',
                                            fontWeight: '700',
                                            cursor: 'pointer',
                                            marginTop: '2px',
                                            fontSize: '14px'
                                        }}
                                    >
                                        Cancelar Reserva
                                    </button>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Custom Message Preview / Editor Modal */}
            {previewMessage && (
                <div
                    style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        background: 'rgba(0,0,0,0.7)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 1100,
                        padding: '16px'
                    }}
                    onClick={() => setPreviewMessage(null)}
                >
                    <div
                        style={{
                            background: 'var(--bg-card)',
                            padding: '20px',
                            borderRadius: '16px',
                            width: '100%',
                            maxWidth: '500px',
                            boxShadow: '0 20px 60px rgba(0,0,0,0.4)',
                            border: '1px solid var(--border)'
                        }}
                        onClick={e => e.stopPropagation()}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span style={{ fontSize: '20px' }}>💬</span>
                                <h4 style={{ margin: 0, fontSize: '16px', fontWeight: '700', color: 'var(--text-primary)' }}>
                                    Mensaje: {previewMessage.title}
                                </h4>
                            </div>
                            <button
                                onClick={() => setPreviewMessage(null)}
                                style={{ background: 'transparent', border: 'none', fontSize: '20px', cursor: 'pointer', color: 'var(--text-secondary)' }}
                            >
                                &times;
                            </button>
                        </div>

                        <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '10px' }}>
                            Puedes editar el texto antes de enviarlo a <strong>{booking.customer_name || 'Cliente'}</strong> ({cleanPhone}):
                        </p>

                        <textarea
                            value={previewMessage.text}
                            onChange={(e) => setPreviewMessage(prev => ({ ...prev, text: e.target.value }))}
                            rows={6}
                            style={{
                                width: '100%',
                                padding: '10px 12px',
                                borderRadius: '10px',
                                border: '1px solid var(--border)',
                                background: 'var(--bg-main)',
                                color: 'var(--text-primary)',
                                fontSize: '13px',
                                lineHeight: '1.5',
                                resize: 'vertical',
                                marginBottom: '16px',
                                fontFamily: 'inherit'
                            }}
                        />

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                            <button
                                type="button"
                                onClick={() => setPreviewMessage(null)}
                                style={{
                                    padding: '8px 14px',
                                    borderRadius: '8px',
                                    border: '1px solid var(--border)',
                                    background: 'var(--bg-main)',
                                    color: 'var(--text-secondary)',
                                    fontSize: '13px',
                                    fontWeight: '600',
                                    cursor: 'pointer'
                                }}
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    window.open(buildWhatsAppUrl(phone, previewMessage.text), '_blank');
                                    setPreviewMessage(null);
                                }}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    padding: '8px 16px',
                                    borderRadius: '8px',
                                    border: 'none',
                                    background: '#25D366',
                                    color: 'white',
                                    fontSize: '13px',
                                    fontWeight: '700',
                                    cursor: 'pointer',
                                    boxShadow: '0 2px 8px rgba(37, 211, 102, 0.3)'
                                }}
                            >
                                <span>📲</span> Enviar por WhatsApp
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

// Mount the content only while open so its hooks always run in the same order
const BookingDetailsModal = ({ isOpen, ...props }) => {
    if (!isOpen || !props.booking) return null;
    return <BookingDetailsModalContent {...props} />;
};

export default BookingDetailsModal;
