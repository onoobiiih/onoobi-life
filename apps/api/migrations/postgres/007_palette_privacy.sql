-- 0.4.0 — paletas visuais (Midnight, Emerald, Clean White, Ocean Blue, Black Premium, personalizada) e ocultar valores.
ALTER TABLE user_preferences ADD COLUMN palette TEXT CHECK (palette IS NULL OR palette IN ('auto', 'midnight', 'emerald', 'clean_white', 'ocean_blue', 'black_premium', 'custom'));
ALTER TABLE user_preferences ADD COLUMN hide_amounts BOOLEAN NOT NULL DEFAULT FALSE;
