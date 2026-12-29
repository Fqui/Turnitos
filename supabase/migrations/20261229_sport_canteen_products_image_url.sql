-- Foto por artículo de la caja (aplicado en producción el 2026-12-29)
ALTER TABLE public.sport_canteen_products ADD COLUMN IF NOT EXISTS image_url TEXT;
COMMENT ON COLUMN public.sport_canteen_products.image_url IS 'Foto del artículo (bucket business-images, carpeta cash-products/)';
