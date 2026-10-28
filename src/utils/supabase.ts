import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

// Kredensial Resmi Supabase Proyek POS Kasir
export const SUPABASE_URL = 'https://pneiclhtlfhvmzufswgg.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_S0D4aXrYfPfFFDIMH2T4GQ_PDzwBD44';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

