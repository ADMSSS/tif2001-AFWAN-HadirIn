import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('❌ Kredensial Supabase belum diatur di file .env!');
  process.exit(1);
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export default supabase;
