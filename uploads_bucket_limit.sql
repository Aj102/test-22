-- =====================================================
-- CFSI Student Portfolio - shared uploads bucket limit
-- =====================================================
-- Supabase Free projects cannot go above 50 MB for one file:
-- the global limit is capped at 50 MB by the plan.
-- Source: https://supabase.com/docs/guides/storage/uploads/file-limits
--
-- So one upload can be up to 50 MB, and each student can keep up to
-- 50 MB in total (the total is set in projects.html, not here).
-- Big recordings should go to YouTube or Google Drive, and the student
-- pastes the link in the live-link field.
--
-- The "uploads" bucket is shared by:
--   * profile photos and featured-project photos, capped at 50 MB in the
--     Welcome.html / Teacher.html pickers;
--   * project archive files, which projects.html allows up to 50 MB per
--     file (the student's total portfolio quota is also 50 MB).
--
-- Supabase Storage applies one per-object limit to the whole bucket, so
-- the bucket must allow the largest upload. This script raises the
-- bucket limit to 50 MB (52,428,800 bytes) only when the current limit
-- is lower. It never lowers a higher limit and leaves a bucket with no
-- per-bucket limit (NULL) untouched.
--
-- Run once in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to re-run.
--
-- Also check Storage -> Settings -> Global file size limit. Supabase
-- enforces whichever is smaller, the global limit or the bucket limit,
-- so it must be 50 MB. On a Free project the dashboard does not allow
-- a higher value.

update storage.buckets
set file_size_limit = 52428800
where id = 'uploads'
  and file_size_limit is not null
  and file_size_limit < 52428800;

-- Verification: returns the resulting bucket limit and a status.
--   * 50 MB or higher: the bucket allows 50 MB uploads, provided the
--     global limit is also 50 MB.
--   * NULL: no bucket cap, so uploads depend on the global limit being
--     50 MB.
--   * Below 50 MB: uploads above the bucket limit will fail.
-- If no row is returned, the bucket id is not "uploads"; check
-- Storage -> Buckets for the exact name.
select
  id,
  public,
  file_size_limit,
  round(file_size_limit / 1048576.0, 2) as bucket_limit_mb,
  50 as photo_picker_limit_mb,
  50 as total_quota_mb,
  case
    when file_size_limit is null then
      'No bucket cap: uploads depend on the global limit (must be 50 MB).'
    when file_size_limit >= 52428800 then
      'OK: bucket allows 50 MB uploads; the global limit must also be 50 MB.'
    else
      'Below 50 MB: uploads above this bucket limit will fail.'
  end as upload_limit_status
from storage.buckets
where id = 'uploads';
