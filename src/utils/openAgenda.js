// "Agenda abierta": free times of the next days for the story the business shares.
// The times come from the same functions as the public booking (availableSlots / rentalSchedule).
import { getDayHours, getSlotInterval, getServiceSlots, getSportSlots, getCourtDurations, timeToMinutes, minutesToTime } from './availableSlots';
import { getRentalSchedule, hasRentalSchedule, getStartOptions } from './rentalSchedule';
import { groupCourtsBySport } from './sports';
import { isRentalBusiness } from './businessUtils';

const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const pad2 = (n) => String(n).padStart(2, '0');
export const toDateKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const isActive = (item) => item && item.active !== false && item.is_active !== false;

function parseJson(value) {
    if (typeof value !== 'string') return value || {};
    try {
        return JSON.parse(value) || {};
    } catch {
        return {};
    }
}

// Dates from today, `count` days
export function nextDates(count, from = new Date()) {
    const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    return Array.from({ length: count }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

// Specialists that do this service, same order of preference as the public booking
function qualifiedSpecialists(business, service) {
    const all = business.specialists || [];
    const pick = (item) => {
        if (Array.isArray(item?.specialists) && item.specialists.length > 0) return item.specialists;
        if (Array.isArray(item?.specialist_ids) && item.specialist_ids.length > 0) {
            const filtered = all.filter(s => item.specialist_ids.includes(s.id));
            if (filtered.length > 0) return filtered;
        }
        if (item?.specialist_id) {
            const filtered = all.filter(s => s.id === item.specialist_id);
            if (filtered.length > 0) return filtered;
        }
        return null;
    };
    return pick(service) || pick((business.services || []).find(s => s.id === service?.id)) || all;
}

// What the slots are measured with: a service, a sport + duration, or a rental duration
export function getAgendaOptions(business) {
    if (!business) return [];

    if (isRentalBusiness(business)) {
        const hours = (Array.isArray(business.rental_duration_options) && business.rental_duration_options.length > 0
            ? business.rental_duration_options
            : [4]).map(Number).filter(h => h > 0);
        return hours.map(h => ({ key: `rental:${h}`, kind: 'rental', label: `${h} h`, durationHours: h }));
    }

    const courts = (business.courts || []).filter(isActive);
    if (business.type === 'sport' || courts.length > 0) {
        const groups = groupCourtsBySport(courts);
        const mixed = groups.length > 1;
        return groups.flatMap(group => {
            const durations = group.key === 'padel' ? [60, 90] : [60];
            return durations.map(duration => ({
                key: `sport:${group.key}:${duration}`,
                kind: 'sport',
                label: `${group.label} · ${duration} min`,
                sport: group.key,
                courts: group.courts,
                mixed,
                duration
            }));
        });
    }

    return (business.services || []).filter(isActive).map(service => ({
        key: `service:${service.id}`,
        kind: 'service',
        label: `${service.name} · ${service.duration || 60} min`,
        service,
        duration: service.duration || 60
    }));
}

// Free start times ("HH:MM") of one date. dayBookings: bookings of that date (rentals: of the date and the day before)
export function getFreeTimes(business, option, date, dayBookings, now = new Date()) {
    if (!business || !option) return [];
    const rules = parseJson(business.booking_rules);
    const minAdvanceHours = Number(rules?.advance_booking?.min_hours) || 0;
    const bufferMinutes = Number(rules?.time?.buffer_minutes) || 0;

    if (option.kind === 'rental') {
        const schedule = getRentalSchedule(business);
        if (!hasRentalSchedule(schedule)) return [];
        return getStartOptions(schedule, date, option.durationHours, dayBookings)
            .filter(o => o.available)
            .map(o => o.time);
    }

    const { open, close, ranges, isClosed } = getDayHours(business, date);
    if (isClosed || (open === '00:00' && close === '00:00')) return [];

    if (option.kind === 'sport') {
        const resources = option.courts;
        const ids = new Set(resources.map(c => c.id));
        const bookings = option.mixed
            ? dayBookings.filter(b => ids.has(b.resource_id) || ids.has(b.court_id))
            : dayBookings;
        const slotOptions = {
            resources,
            openingTime: open,
            closingTime: close,
            timeRanges: ranges,
            interval: getSlotInterval(business, option.mixed ? option.sport : (business.category || '')),
            existingBookings: bookings,
            selectedDate: date,
            businessCapacity: (!option.mixed && business.capacity) || resources.reduce((sum, r) => sum + (r.capacity || 1), 0),
            minAdvanceHours,
            bufferMinutes,
            now
        };
        // A court has to be free for the whole chosen duration
        return getSportSlots(slotOptions)
            .filter(slot => slot.availableCourts.some(c => getCourtDurations(slotOptions, c.id, slot.time, [option.duration]).length > 0))
            .map(slot => slot.time);
    }

    const specialists = qualifiedSpecialists(business, option.service);
    const resources = specialists.length > 0
        ? specialists.map(s => ({ id: s.id, capacity: s.capacity || 1 }))
        : [{ id: option.service?.id || 'no-specialist', capacity: 1 }];
    return getServiceSlots({
        resources,
        specialists,
        openingTime: open,
        closingTime: close,
        timeRanges: ranges,
        interval: getSlotInterval(business),
        existingBookings: dayBookings,
        selectedDate: date,
        businessCapacity: business.capacity || specialists.length || resources.length,
        serviceDuration: option.duration,
        minAdvanceHours,
        bufferMinutes,
        now
    }).map(slot => slot.time);
}

// Up to `max` times spread over the day (morning to evening), not just the first ones
export function pickSpread(times, max) {
    if (times.length <= max) return times;
    if (max <= 1) return times.slice(0, 1);
    const picked = new Set();
    for (let i = 0; i < max; i++) picked.add(Math.round(i * (times.length - 1) / (max - 1)));
    return [...picked].sort((a, b) => a - b).map(i => times[i]);
}

// Bookings that matter for one date (rentals also look at the day before)
function bookingsForDate(option, date, bookingsByDate) {
    const own = bookingsByDate[toDateKey(date)] || [];
    if (option?.kind !== 'rental') return own;
    const prev = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
    return [...(bookingsByDate[toDateKey(prev)] || []), ...own];
}

// Free start times of each court of a sport option, as Sets (same rules as the public booking)
function freeByCourt(business, option, date, dayBookings, now) {
    return option.courts.map(court => new Set(getFreeTimes(business, { ...option, courts: [court], mixed: true }, date, dayBookings, now)));
}

// "Cancha 1 (blindex)" -> "Cancha 1": the header of a narrow column
export function shortCourtName(name) {
    return String(name || '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim() || 'Cancha';
}

const BOARD_MAX_ROWS = 9;

// One day, court by court: rows every `duration` minutes from opening, each with free/busy per court.
// fromHour hides the earlier rows. Returns { courts: [names], rows: [{ time, free: [bool] }] }
export function buildCourtBoard(business, option, date, bookingsByDate, { fromHour = 0 } = {}, now = new Date()) {
    if (!business || option?.kind !== 'sport') return { courts: [], rows: [] };
    const { open, close, ranges, isClosed } = getDayHours(business, date);
    if (isClosed || (open === '00:00' && close === '00:00')) return { courts: [], rows: [] };

    const windows = (Array.isArray(ranges) ? ranges.filter(r => r?.open && r?.close) : []);
    const spans = (windows.length > 0 ? windows : [{ open, close }]).map(w => {
        const start = timeToMinutes(w.open);
        let end = timeToMinutes(w.close);
        if (end <= start) end += 1440;
        return [start, end];
    });

    const dayBookings = bookingsForDate(option, date, bookingsByDate);
    const free = freeByCourt(business, option, date, dayBookings, now);
    // Times a court could take with no bookings at all: tells busy rows from past or closed ones
    const possible = new Set(getFreeTimes(business, { ...option, courts: [option.courts[0]], mixed: true }, date, [], now));

    // Rows a whole turn apart, on the same start grid as the public booking
    const interval = getSlotInterval(business, option.mixed ? option.sport : (business.category || '')) || 30;
    const step = Math.max(interval, Math.ceil(option.duration / interval) * interval);
    let rows = [];
    spans.forEach(([start, end]) => {
        for (let t = start; t + option.duration <= end; t += step) {
            if (t < fromHour * 60) continue;
            const time = minutesToTime(t);
            if (!possible.has(time)) continue;
            rows.push({ time, free: free.map(set => set.has(time)) });
        }
    });

    // Too many rows: first drop the fully booked ones at the start, then spread over the day
    while (rows.length > BOARD_MAX_ROWS && rows.length > 0 && !rows[0].free.some(Boolean)) rows.shift();
    // Still too many: keep every 2nd (3rd...) row so the times stay evenly spaced
    if (rows.length > BOARD_MAX_ROWS) {
        const stride = Math.ceil(rows.length / BOARD_MAX_ROWS);
        rows = rows.filter((_, i) => i % stride === 0);
    }
    if (!rows.some(row => row.free.some(Boolean))) rows = [];

    return { courts: option.courts.map(c => shortCourtName(c.name)), rows };
}

// Part of the day of a "HH:MM": morning before 13, afternoon before 19, then night (after midnight too)
function bandOf(time) {
    const minutes = timeToMinutes(time);
    if (minutes < 6 * 60) return 'night';
    if (minutes < 13 * 60) return 'morning';
    if (minutes < 19 * 60) return 'afternoon';
    return 'night';
}

// Several days split in morning / afternoon / night, each time with how many courts are free.
// [{ key, name, dayNumber, bands: { morning: [{ time, courts }], afternoon, night } }]
export function buildBandDays(business, option, dates, bookingsByDate, maxPerBand = 3, now = new Date()) {
    if (option?.kind !== 'sport') return [];
    return dates.map(date => {
        const dayBookings = bookingsForDate(option, date, bookingsByDate);
        const free = freeByCourt(business, option, date, dayBookings, now);
        const times = getFreeTimes(business, option, date, dayBookings, now);
        const bands = { morning: [], afternoon: [], night: [] };
        times.forEach(time => {
            const courts = free.filter(set => set.has(time)).length;
            if (courts > 0) bands[bandOf(time)].push({ time, courts });
        });
        Object.keys(bands).forEach(k => { bands[k] = pickSpread(bands[k], maxPerBand); });
        return { key: toDateKey(date), name: DAY_NAMES[date.getDay()], dayNumber: date.getDate(), bands };
    }).filter(day => day.bands.morning.length + day.bands.afternoon.length + day.bands.night.length > 0);
}

// Days with free times, ready to draw: [{ key, name, dayNumber, times }]
export function buildAgendaDays(business, option, dates, bookingsByDate, maxPerDay, now = new Date()) {
    return dates.map(date => {
        const key = toDateKey(date);
        let dayBookings = bookingsByDate[key] || [];
        if (option?.kind === 'rental') {
            const prev = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
            dayBookings = [...(bookingsByDate[toDateKey(prev)] || []), ...dayBookings];
        }
        const times = pickSpread(getFreeTimes(business, option, date, dayBookings, now), maxPerDay);
        return { key, name: DAY_NAMES[date.getDay()], dayNumber: date.getDate(), times };
    }).filter(day => day.times.length > 0);
}
