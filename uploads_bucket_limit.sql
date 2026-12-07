-- =====================================================
-- CFSI Student Portfolio - shared uploads bucket limit
-- =====================================================
-- The "uploads" bucket is shared by:
--   * profile photos and featured-project photos, capped at 25 MB in the
--     Welcome.html / Teacher.html pickers;
--   * project archive files, which projects.html allows up to 50 MB
--     (subject to the student's 50 MB total portfolio quota).
--
-- Supabase Storage applies one per-object limit to the whole bucket, so
-- the bucket must allow the larger archive size. Raising it to 50 MB
-- does not raise the photo limit: those pickers still reject files over
-- 25 MB before upload.
--
-- This script raises the bucket limit to 50 MB (52,428,800 bytes) only
-- when the current limit is lower. It never lowers a higher limit and
-- leaves a bucket with no per-bucket limit (NULL) untouched.
--
-- Run once in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to re-run.
--
-- Also check Storage -> Settings -> Global file size limit. Supabase
-- enforces whichever is smaller, the global limit or the bucket limit,
-- so it must be 50 MB or higher for 50 MB archives. Photos remain
-- limited to 25 MB by the pickers regardless of this bucket setting.

update storage.buckets
set file_size_limit = 52428800
where id = 'uploads'
  and file_size_limit is not null
  and file_size_limit < 52428800;

-- Verification: returns the resulting bucket limit and a status.
--   * 50 MB or higher: the bucket allows 50 MB archives, provided the
--     global limit is also 50 MB or higher; photos stay capped at 25 MB
--     by the picker.
--   * NULL: no bucket cap, so archives depend on the global limit being
--     50 MB or higher; photos stay capped at 25 MB by the picker.
--   * Below 50 MB: archives above the bucket limit will still fail;
--     photos stay capped at 25 MB by the picker.
-- If no row is returned, the bucket id is not "uploads"; check
-- Storage -> Buckets for the exact name.
select
  id,
  public,
  file_size_limit,
  round(file_size_limit / 1048576.0, 2) as bucket_limit_mb,
  25 as photo_picker_limit_mb,
  50 as archive_target_mb,
  case
    when file_size_limit is null then
      'No bucket cap: archives depend on the global limit (must be 50 MB or higher); photos stay at 25 MB in the picker.'
    when file_size_limit >= 52428800 then
      'OK: bucket allows 50 MB archives; the global limit must also be 50 MB or higher; photos stay at 25 MB in the picker.'
    else
      'Below 50 MB: archives above this bucket limit will fail; photos stay at 25 MB in the picker.'
  end as upload_limit_status
from storage.buckets
where id = 'uploads';
