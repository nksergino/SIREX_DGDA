import { createClient } from '@supabase/supabase-js';

// SIREX_DGDA is the only supported backend. The values are pinned here because
// the hosting environment has repeatedly reset .env to a stale project.
const SIREX_URL = 'https://mwwdomavlkifgcajdzpp.supabase.co';
const SIREX_ANON_KEY = 'sb_publishable_m6RoVaL3r4e6EnFA3PHl1Q_R837ImJ-';

export const isConfigured = true;
export const supabase = createClient(SIREX_URL, SIREX_ANON_KEY);
