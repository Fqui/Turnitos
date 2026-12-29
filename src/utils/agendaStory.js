// "Agenda abierta" story (1080x1920) drawn with Canvas in the browser: no server, no cost.
// Three templates: 'elegant' (nude, serif + script), 'brand' (business color) and 'photo' (cover).
import { parseFrame } from './imageFrame';

export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;

export const STORY_TEMPLATES = [
    { key: 'elegant', label: 'Elegante' },
    { key: 'brand', label: 'Color del negocio' },
    { key: 'photo', label: 'Con foto' }
];

// Courts: 'board' (one day, court by court) and 'bands' (several days in morning/afternoon/night) first
export const SPORT_STORY_TEMPLATES = [
    { key: 'board', label: 'Tablero', perCourt: true },
    { key: 'bands', label: 'Franjas con foto', perCourt: true },
    { key: 'brand', label: 'Color del negocio' },
    { key: 'photo', label: 'Con foto' }
];

export const getStoryTemplates = (option) => (option?.kind === 'sport' ? SPORT_STORY_TEMPLATES : STORY_TEMPLATES);

const SPORT_HOOKS = { padel: '¿Sale pádel?', futbol: '¿Sale fulbito?', tenis: '¿Sale tenis?' };

const SANS = '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, sans-serif';
const SERIF = '"Cormorant Garamond", Georgia, "Times New Roman", serif';
const SCRIPT = '"Great Vibes", "Brush Script MT", cursive';
const EXTRA_FONTS_URL = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600&family=Great+Vibes&display=swap';

const PAD_X = 88;
const CONTENT_W = STORY_WIDTH - PAD_X * 2;

// Link icon (24x24 strokes), drawn with Path2D
const LINK_PATHS = [
    'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1',
    'M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1'
];

const withTimeout = (promise, ms) => Promise.race([promise, new Promise(resolve => setTimeout(resolve, ms))]);

let extraFontsLink = null;

// Plus Jakarta Sans (bundled) and the elegant template fonts must be ready before drawing,
// or the canvas falls back to the system font for good
export async function loadStoryFonts() {
    if (typeof document === 'undefined' || !document.fonts) return;
    if (!extraFontsLink) {
        // Italic Plus Jakarta Sans (bundled, only the story uses it) for the sport templates
        await import('@fontsource-variable/plus-jakarta-sans/wght-italic.css').catch(() => null);
        extraFontsLink = document.createElement('link');
        extraFontsLink.rel = 'stylesheet';
        extraFontsLink.href = EXTRA_FONTS_URL;
        document.head.appendChild(extraFontsLink);
        await withTimeout(new Promise(resolve => {
            extraFontsLink.onload = resolve;
            extraFontsLink.onerror = resolve;
        }), 3000);
    }
    const faces = [
        `600 40px ${SANS}`, `700 40px ${SANS}`, `800 40px ${SANS}`, `italic 800 40px ${SANS}`,
        `500 40px ${SERIF}`, `600 40px ${SERIF}`, `400 40px ${SCRIPT}`
    ];
    await withTimeout(Promise.all(faces.map(face => document.fonts.load(face).catch(() => null))), 4000);
}

// Images from Supabase Storage need CORS to keep the canvas exportable; on failure, null (drawn without it)
export function loadStoryImage(url) {
    const { src } = parseFrame(url || '');
    if (!src) return Promise.resolve(null);
    const attempt = (href) => new Promise(resolve => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = href;
    });
    // A copy cached without CORS headers fails once: retry skipping the cache
    return withTimeout(attempt(src).then(img => img || attempt(`${src}${src.includes('?') ? '&' : '?'}agenda=1`)), 8000)
        .then(img => img || null);
}

function hexToRgb(hex) {
    const value = String(hex || '').trim().replace('#', '');
    const full = value.length === 3 ? value.split('').map(c => c + c).join('') : value;
    if (!/^[0-9a-f]{6}$/i.test(full)) return null;
    return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16));
}

function luminance(rgb) {
    const [r, g, b] = rgb.map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const isLight = (hex) => {
    const rgb = hexToRgb(hex);
    return rgb ? luminance(rgb) > 0.45 : false;
};

function initials(name) {
    return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'T';
}

function setFont(ctx, weight, size, family, spacing = 0) {
    // weight may carry the style: 'italic 800'
    ctx.font = `${weight} ${size}px ${family}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
}

// Largest size (down to min) at which the text fits maxWidth
function fitFont(ctx, text, weight, size, family, maxWidth, min = 20, spacing = 0) {
    let current = size;
    setFont(ctx, weight, current, family, spacing);
    while (current > min && ctx.measureText(text).width > maxWidth) {
        current -= 2;
        setFont(ctx, weight, current, family, spacing);
    }
    return current;
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) {
        ctx.roundRect(x, y, w, h, r);
    } else {
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }
}

// Image filling the box (object-fit: cover) around a focus point in %
function drawCover(ctx, img, x, y, w, h, focus = { x: 50, y: 50 }, zoom = 1) {
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * Math.max(1, zoom || 1);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    const dx = x + (w - dw) * (focus.x / 100);
    const dy = y + (h - dh) * (focus.y / 100);
    ctx.drawImage(img, dx, dy, dw, dh);
}

function drawLogo(ctx, { logo, name }, cx, cy, size, { bg, fg, family, weight }) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();
    if (logo) {
        ctx.clip();
        drawCover(ctx, logo, cx - size / 2, cy - size / 2, size, size);
    } else {
        ctx.fillStyle = fg;
        setFont(ctx, weight, Math.round(size * 0.38), family);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(initials(name), cx, cy + 2);
    }
    ctx.restore();
}

function drawLinkPill(ctx, url, centerY, { bg, fg }) {
    const height = 116;
    const iconSize = 44;
    const gap = 18;
    const fontSize = fitFont(ctx, url, 700, 46, SANS, CONTENT_W - 96 - iconSize - gap, 26);
    const textW = ctx.measureText(url).width;
    const width = Math.min(CONTENT_W, textW + iconSize + gap + 96);
    const x = (STORY_WIDTH - width) / 2;
    const y = centerY - height / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.12)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 6;
    roundRect(ctx, x, y, width, height, height / 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.restore();

    // Icon
    ctx.save();
    ctx.translate(x + 48, centerY - iconSize / 2);
    ctx.scale(iconSize / 24, iconSize / 24);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    LINK_PATHS.forEach(d => ctx.stroke(new Path2D(d)));
    ctx.restore();

    setFont(ctx, 700, fontSize, SANS);
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(url, x + 48 + iconSize + gap, centerY + 2);
}

// Days with their time chips between top and bottom, scaled down to fit
function drawDays(ctx, days, columns, top, bottom, style) {
    if (days.length === 0) return;
    const natural = { label: 58, labelGap: 18, chip: 100, dayGap: 48 };
    const available = bottom - top;
    const blockH = natural.label + natural.labelGap + natural.chip;
    // Many days: first the space between days gets tighter, then everything scales down
    let naturalGap = natural.dayGap;
    if (days.length > 1 && days.length * blockH + (days.length - 1) * naturalGap > available) {
        naturalGap = Math.max(22, (available - days.length * blockH) / (days.length - 1));
    }
    const scale = Math.min(1, available / (days.length * blockH + (days.length - 1) * naturalGap));
    const label = natural.label * scale;
    const labelGap = natural.labelGap * scale;
    const chipH = natural.chip * scale;
    const dayGap = naturalGap * scale;
    const total = days.length * (label + labelGap + chipH) + (days.length - 1) * dayGap;

    const chipGap = columns > 4 ? 14 : 20;
    const chipW = (CONTENT_W - chipGap * (columns - 1)) / columns;
    const chipFont = Math.round((columns > 4 ? 40 : 48) * Math.max(scale, 0.8));

    let y = top + Math.max(0, (bottom - top - total) / 2);
    days.forEach(day => {
        // Day name
        style.dayFont(ctx, Math.round(label * 0.92));
        ctx.fillStyle = style.dayColor;
        ctx.textBaseline = 'middle';
        ctx.textAlign = style.align === 'center' ? 'center' : 'left';
        ctx.fillText(style.dayText(day), style.align === 'center' ? STORY_WIDTH / 2 : PAD_X, y + label / 2);
        y += label + labelGap;

        // Time chips
        const rowW = day.times.length * chipW + (day.times.length - 1) * chipGap;
        let x = style.align === 'center' ? (STORY_WIDTH - rowW) / 2 : PAD_X;
        day.times.forEach(time => {
            roundRect(ctx, x, y, chipW, chipH, style.chipRadius);
            if (style.chipFill) {
                ctx.fillStyle = style.chipFill;
                ctx.fill();
            }
            if (style.chipStroke) {
                ctx.strokeStyle = style.chipStroke;
                ctx.lineWidth = 3;
                ctx.stroke();
            }
            setFont(ctx, style.chipWeight, chipFont, SANS);
            ctx.fillStyle = style.chipText;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(time, x + chipW / 2, y + chipH / 2 + 2);
            x += chipW + chipGap;
        });
        y += chipH + dayGap;
    });
}

function drawElegant(ctx, data) {
    const ink = '#5a3a2a';
    const bg = ctx.createRadialGradient(STORY_WIDTH * 0.8, STORY_HEIGHT * 0.2, 60, STORY_WIDTH * 0.8, STORY_HEIGHT * 0.2, STORY_HEIGHT * 1.05);
    bg.addColorStop(0, '#f3e7db');
    bg.addColorStop(0.55, '#e7d2bf');
    bg.addColorStop(1, '#d8bea7');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);

    drawLogo(ctx, data, STORY_WIDTH / 2, 230, 150, { bg: 'rgba(255,255,255,0.55)', fg: ink, family: SERIF, weight: 600 });

    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    setFont(ctx, 500, 150, SERIF, 9);
    ctx.fillText('AGENDA', STORY_WIDTH / 2, 480);
    setFont(ctx, 400, 150, SCRIPT);
    ctx.fillText('abierta', STORY_WIDTH / 2, 600);

    drawDays(ctx, data.days, data.columns, 680, 1560, {
        align: 'center',
        dayFont: (c, size) => setFont(c, 600, size, SERIF, 5),
        dayText: day => `${day.name.toUpperCase()} ${day.dayNumber}`,
        dayColor: ink,
        chipFill: 'rgba(255,255,255,0.45)',
        chipRadius: 18,
        chipWeight: 600,
        chipText: '#6b4a38'
    });

    setFont(ctx, 400, 92, SCRIPT);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Agendá tu turno:', STORY_WIDTH / 2, 1680);
    drawLinkPill(ctx, data.link, 1770, { bg: '#ffffff', fg: ink });
}

function drawBrand(ctx, data) {
    const color = hexToRgb(data.color) ? data.color : '#3ECF8E';
    const light = isLight(color);
    const ink = light ? '#0E1411' : '#ffffff';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);

    // Soft circles for depth
    ctx.fillStyle = light ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.arc(STORY_WIDTH * 0.95, STORY_HEIGHT * 0.9, 620, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-80, 120, 300, 0, Math.PI * 2);
    ctx.fill();

    drawLogo(ctx, data, STORY_WIDTH / 2, 230, 150, { bg: '#ffffff', fg: light ? '#0E1411' : color, family: SANS, weight: 800 });

    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    setFont(ctx, 800, 124, SANS, -2);
    ctx.fillText('Turnos libres', STORY_WIDTH / 2, 470);
    ctx.globalAlpha = 0.85;
    fitFont(ctx, data.name, 600, 46, SANS, CONTENT_W, 28);
    ctx.fillText(data.name, STORY_WIDTH / 2, 545);
    ctx.globalAlpha = 1;

    drawDays(ctx, data.days, data.columns, 640, 1570, {
        align: 'left',
        dayFont: (c, size) => setFont(c, 800, Math.round(size * 0.9), SANS, 3),
        dayText: day => `${day.name.toUpperCase()} ${day.dayNumber}`,
        dayColor: ink,
        chipFill: light ? '#0E1411' : '#ffffff',
        chipRadius: 16,
        chipWeight: 800,
        chipText: light ? '#ffffff' : color
    });

    setFont(ctx, 700, 54, SANS);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Reservá en 1 minuto', STORY_WIDTH / 2, 1680);
    drawLinkPill(ctx, data.link, 1770, light ? { bg: '#ffffff', fg: '#0E1411' } : { bg: '#0E1411', fg: '#ffffff' });
}

function drawPhoto(ctx, data) {
    const accent = hexToRgb(data.color) && isLight(data.color) ? data.color : '#F48FB1';
    ctx.fillStyle = '#1b1b1b';
    ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);
    if (data.cover) {
        const frame = data.coverFrame || { x: 50, y: 50, z: 1 };
        drawCover(ctx, data.cover, 0, 0, STORY_WIDTH, STORY_HEIGHT, frame, frame.z);
    } else if (hexToRgb(data.color)) {
        const fallback = ctx.createLinearGradient(0, 0, STORY_WIDTH, STORY_HEIGHT);
        fallback.addColorStop(0, data.color);
        fallback.addColorStop(1, '#111111');
        ctx.fillStyle = fallback;
        ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);
    }
    const shade = ctx.createLinearGradient(0, 0, 0, STORY_HEIGHT);
    shade.addColorStop(0, 'rgba(0,0,0,0.55)');
    shade.addColorStop(0.45, 'rgba(0,0,0,0.68)');
    shade.addColorStop(1, 'rgba(0,0,0,0.85)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha = 0.9;
    fitFont(ctx, data.name.toUpperCase(), 700, 46, SANS, CONTENT_W, 26, 6);
    ctx.fillText(data.name.toUpperCase(), STORY_WIDTH / 2, 230);
    ctx.globalAlpha = 1;
    setFont(ctx, 800, 128, SANS, -2);
    ctx.fillText('¿Turno?', STORY_WIDTH / 2, 400);
    ctx.fillText('Quedan estos', STORY_WIDTH / 2, 525);

    drawDays(ctx, data.days, data.columns, 630, 1570, {
        align: 'left',
        dayFont: (c, size) => setFont(c, 700, Math.round(size * 0.9), SANS, 1),
        dayText: day => `${day.name} ${day.dayNumber}`,
        dayColor: accent,
        chipFill: 'rgba(255,255,255,0.08)',
        chipStroke: 'rgba(255,255,255,0.55)',
        chipRadius: 16,
        chipWeight: 700,
        chipText: '#ffffff'
    });

    setFont(ctx, 600, 48, SANS);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Reservá online', STORY_WIDTH / 2, 1680);
    drawLinkPill(ctx, data.link, 1770, { bg: accent, fg: '#0E1411' });
}

// ---------- Courts ----------

const INK = '#0E1411';

function sportAccent(color) {
    const accent = hexToRgb(color) ? color : '#3ECF8E';
    return { accent, accentInk: isLight(accent) ? INK : '#ffffff' };
}

// Background photo with the cover's focus point, or a soft glow of the accent without photo
function drawSportBackground(ctx, data, height, accent) {
    if (data.cover) {
        const frame = data.coverFrame || { x: 50, y: 50, z: 1 };
        drawCover(ctx, data.cover, 0, 0, STORY_WIDTH, height, frame, frame.z);
        return true;
    }
    const glow = ctx.createRadialGradient(STORY_WIDTH * 0.75, 0, 40, STORY_WIDTH * 0.75, 0, height * 1.1);
    glow.addColorStop(0, accent);
    glow.addColorStop(1, 'rgba(14,20,17,0)');
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, STORY_WIDTH, height);
    ctx.globalAlpha = 1;
    return false;
}

// Rounded label with text, left aligned at x; returns its width
function drawTag(ctx, text, x, centerY, { bg, fg, size = 40, height = 72, padX = 24 }) {
    setFont(ctx, 800, size, SANS);
    const width = ctx.measureText(text).width + padX * 2;
    roundRect(ctx, x, centerY - height / 2, width, height, 14);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + padX, centerY + 2);
    return width;
}

function drawBoard(ctx, data) {
    const { accent, accentInk } = sportAccent(data.color);
    const board = data.board || { courts: [], rows: [] };
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);

    const photoH = 760;
    drawSportBackground(ctx, data, photoH, accent);
    const shade = ctx.createLinearGradient(0, 0, 0, photoH);
    shade.addColorStop(0, 'rgba(14,20,17,0.25)');
    shade.addColorStop(0.45, 'rgba(14,20,17,0.4)');
    shade.addColorStop(1, INK);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, STORY_WIDTH, photoH);

    // Logo and name
    const logoSize = 120;
    drawLogo(ctx, data, PAD_X + logoSize / 2, 96 + logoSize / 2, logoSize, { bg: '#ffffff', fg: INK, family: SANS, weight: 800 });
    ctx.beginPath();
    ctx.arc(PAD_X + logoSize / 2, 96 + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 12;
    fitFont(ctx, data.name, 800, 42, SANS, CONTENT_W - logoSize - 26, 26);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(data.name, PAD_X + logoSize + 26, 96 + logoSize / 2);
    ctx.restore();

    // Title and tags
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    setFont(ctx, 'italic 800', 132, SANS, -4);
    ctx.fillText('CANCHAS', PAD_X, 520);
    ctx.fillText('LIBRES', PAD_X, 640);
    const tagW = drawTag(ctx, data.dayLabel || '', PAD_X, 712, { bg: accent, fg: accentInk });
    if (data.durationLabel) {
        drawTag(ctx, `Turnos de ${data.durationLabel}`, PAD_X + tagW + 16, 712, { bg: 'rgba(255,255,255,0.14)', fg: '#ffffff' });
    }

    // Grid: one column per court
    const top = 800;
    const bottom = 1610;
    const hourW = 170;
    const gap = 14;
    const cols = Math.max(1, board.courts.length);
    const colW = (CONTENT_W - hourW - gap * cols) / cols;
    const headerH = 50;
    const rows = board.rows;
    const cellH = rows.length > 0 ? Math.min(92, (bottom - top - headerH - gap - gap * (rows.length - 1)) / rows.length) : 92;
    const cellText = Math.round(Math.min(36, cellH * 0.4));

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    board.courts.forEach((court, i) => {
        const cx = PAD_X + hourW + gap + i * (colW + gap) + colW / 2;
        fitFont(ctx, court, 700, 30, SANS, colW - 8, 18);
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillText(court, cx, top + headerH / 2);
    });

    let y = top + headerH + gap;
    rows.forEach(row => {
        setFont(ctx, 800, Math.round(Math.min(44, cellH * 0.5)), SANS);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.fillText(row.time, PAD_X, y + cellH / 2 + 2);
        row.free.forEach((isFree, i) => {
            const x = PAD_X + hourW + gap + i * (colW + gap);
            roundRect(ctx, x + 1.5, y + 1.5, colW - 3, cellH - 3, 18);
            ctx.textAlign = 'center';
            if (isFree) {
                ctx.fillStyle = accent;
                ctx.fill();
                fitFont(ctx, 'LIBRE', 800, cellText, SANS, colW - 16, 16, 1);
                ctx.fillStyle = accentInk;
                ctx.fillText('LIBRE', x + colW / 2, y + cellH / 2 + 2);
            } else {
                ctx.save();
                ctx.setLineDash([12, 10]);
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'rgba(255,255,255,0.18)';
                ctx.stroke();
                ctx.restore();
                fitFont(ctx, 'Ocupada', 600, Math.round(cellText * 0.85), SANS, colW - 16, 14);
                ctx.fillStyle = 'rgba(255,255,255,0.3)';
                ctx.fillText('Ocupada', x + colW / 2, y + cellH / 2 + 2);
            }
        });
        y += cellH + gap;
    });
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    setFont(ctx, 700, 38, SANS);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Reservá tu cancha en', STORY_WIDTH / 2, 1690);
    drawLinkPill(ctx, data.link, 1780, { bg: '#ffffff', fg: INK });
}

const BAND_LABELS = [['morning', 'Mañana'], ['afternoon', 'Tarde'], ['night', 'Noche']];

function drawBands(ctx, data) {
    const { accent, accentInk } = sportAccent(data.color);
    const days = data.bandDays || [];
    const courtCount = Math.max(1, data.courtCount || 1);
    const showDots = courtCount <= 4;

    ctx.fillStyle = '#111512';
    ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);
    if (!drawSportBackground(ctx, data, STORY_HEIGHT, accent)) {
        const fallback = ctx.createLinearGradient(0, 0, STORY_WIDTH, STORY_HEIGHT);
        fallback.addColorStop(0, accent);
        fallback.addColorStop(1, '#111111');
        ctx.fillStyle = fallback;
        ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);
    }
    const shade = ctx.createLinearGradient(0, 0, 0, STORY_HEIGHT);
    shade.addColorStop(0, 'rgba(8,12,10,0.55)');
    shade.addColorStop(0.4, 'rgba(8,12,10,0.78)');
    shade.addColorStop(1, 'rgba(8,12,10,0.92)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);

    // Logo + name, centered together
    const logoSize = 86;
    const name = data.name.toUpperCase();
    const nameSize = fitFont(ctx, name, 800, 38, SANS, CONTENT_W - logoSize - 20, 24, 1);
    const groupW = logoSize + 20 + ctx.measureText(name).width;
    const gx = (STORY_WIDTH - groupW) / 2;
    drawLogo(ctx, data, gx + logoSize / 2, 150, logoSize, { bg: '#ffffff', fg: INK, family: SANS, weight: 800 });
    setFont(ctx, 800, nameSize, SANS, 1);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, gx + logoSize + 20, 152);

    // Hook and subtitle
    const hook = SPORT_HOOKS[data.sport] || '¿Sale partido?';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    fitFont(ctx, hook, 'italic 800', 150, SANS, CONTENT_W, 80, -5);
    ctx.fillText(hook, STORY_WIDTH / 2, 380);
    setFont(ctx, 600, 42, SANS);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText(data.durationLabel ? `Turnos libres de ${data.durationLabel}` : 'Turnos libres', STORY_WIDTH / 2, 460);

    // Day cards, scaled down together when they don't fit
    const left = 64;
    const cardW = STORY_WIDTH - left * 2;
    const pad = 26;
    const bandH = 66;
    const bandGap = 14;
    const cardH = pad * 2 + bandH * 3 + bandGap * 2;
    const cardGap = 26;
    const top = 530;
    const bottom = showDots ? 1580 : 1640;
    const natural = days.length * cardH + Math.max(0, days.length - 1) * cardGap;
    const scale = Math.min(1, (bottom - top) / Math.max(1, natural));
    const offsetX = left + (cardW - cardW * scale) / 2;
    const startY = top + Math.max(0, (bottom - top - natural * scale) / 2);

    ctx.save();
    ctx.translate(offsetX, startY);
    ctx.scale(scale, scale);
    days.forEach((day, d) => {
        const y = d * (cardH + cardGap);
        roundRect(ctx, 0, y, cardW, cardH, 30);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.stroke();

        // Day: short name + big number
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        setFont(ctx, 800, 34, SANS, 2);
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText(day.name.slice(0, 3).toUpperCase(), pad + 4, y + cardH / 2 - 28);
        setFont(ctx, 'italic 800', 96, SANS, -3);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(day.dayNumber), pad, y + cardH / 2 + 62);
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

        const labelX = pad + 150;
        const chipsX = labelX + 124;
        const chipsMax = cardW - pad;
        BAND_LABELS.forEach(([key, label], b) => {
            const cy = y + pad + b * (bandH + bandGap) + bandH / 2;
            if (key === 'night') {
                drawTag(ctx, label, labelX, cy, { bg: accent, fg: accentInk, size: 30, height: 48, padX: 12 });
            } else {
                setFont(ctx, 700, 30, SANS);
                ctx.fillStyle = 'rgba(255,255,255,0.7)';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(label, labelX, cy + 2);
            }

            const items = day.bands[key] || [];
            if (items.length === 0) {
                setFont(ctx, 600, 30, SANS);
                ctx.fillStyle = 'rgba(255,255,255,0.4)';
                ctx.textAlign = 'left';
                ctx.fillText('Completo', chipsX, cy + 2);
                return;
            }
            let x = chipsX;
            items.forEach(({ time, courts }) => {
                setFont(ctx, 800, 34, SANS);
                const textW = ctx.measureText(time).width;
                const extraW = showDots ? courtCount * 17 : 54;
                const chipW = 18 + textW + 10 + extraW + 12;
                if (x + chipW > chipsMax) return;
                roundRect(ctx, x, cy - bandH / 2, chipW, bandH, 14);
                ctx.fillStyle = '#ffffff';
                ctx.fill();
                ctx.fillStyle = INK;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(time, x + 18, cy + 2);
                const dx = x + 18 + textW + 10;
                if (showDots) {
                    for (let k = 0; k < courtCount; k++) {
                        ctx.beginPath();
                        ctx.arc(dx + 6 + k * 17, cy, 6, 0, Math.PI * 2);
                        ctx.fillStyle = k < courts ? accent : '#cfd6d2';
                        ctx.fill();
                    }
                } else {
                    setFont(ctx, 800, 26, SANS);
                    ctx.fillStyle = '#5b6470';
                    ctx.fillText(`×${courts}`, dx, cy + 2);
                }
                x += chipW + 10;
            });
        });
    });
    ctx.restore();

    if (showDots) {
        setFont(ctx, 600, 30, SANS);
        const legend = '= una cancha libre en ese horario';
        const legendW = 14 + 12 + ctx.measureText(legend).width;
        const lx = (STORY_WIDTH - legendW) / 2;
        ctx.beginPath();
        ctx.arc(lx + 7, 1630, 7, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(legend, lx + 26, 1632);
    }

    drawLinkPill(ctx, data.link, 1770, { bg: accent, fg: accentInk });
}

const DRAWERS = { elegant: drawElegant, brand: drawBrand, photo: drawPhoto, board: drawBoard, bands: drawBands };

// data: { template, name, link, color, logo (img|null), cover (img|null), coverFrame, days, columns }
// courts: board ({ courts, rows }), dayLabel, bandDays, courtCount, sport, durationLabel
export function drawAgendaStory(canvas, data) {
    canvas.width = STORY_WIDTH;
    canvas.height = STORY_HEIGHT;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, STORY_WIDTH, STORY_HEIGHT);
    (DRAWERS[data.template] || drawElegant)(ctx, data);
    return canvas;
}

// PNG of the canvas; null when the browser refuses (canvas tainted by an image without CORS)
export function storyToBlob(canvas) {
    return new Promise(resolve => {
        try {
            canvas.toBlob(blob => resolve(blob), 'image/png');
        } catch {
            resolve(null);
        }
    });
}
