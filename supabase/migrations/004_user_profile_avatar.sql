-- ============================================================================
-- NutriSense Migration 004: User Profile Avatar Persistence & Storage Bucket
-- Safe, additive, idempotent migration. Does NOT modify or drop existing data.
-- ============================================================================

-- 1. Add avatar_url column to public.user_profiles
ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS avatar_url TEXT NOT NULL DEFAULT '';

-- 2. Create public Supabase Storage bucket 'avatars' (5MB limit, raster images only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = true,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 3. Storage RLS Policies for bucket 'avatars'
-- Public read so avatar URLs render reliably across NutriSense & FitJourney
DROP POLICY IF EXISTS "avatars_public_read" ON storage.objects;
CREATE POLICY "avatars_public_read"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'avatars');

-- Authenticated users may upload only inside their own folder: <auth.uid()>/...
DROP POLICY IF EXISTS "avatars_auth_insert_own" ON storage.objects;
CREATE POLICY "avatars_auth_insert_own"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

-- Authenticated users may update/replace only files inside their own folder
DROP POLICY IF EXISTS "avatars_auth_update_own" ON storage.objects;
CREATE POLICY "avatars_auth_update_own"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );

-- Authenticated users may delete only files inside their own folder
DROP POLICY IF EXISTS "avatars_auth_delete_own" ON storage.objects;
CREATE POLICY "avatars_auth_delete_own"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  );
