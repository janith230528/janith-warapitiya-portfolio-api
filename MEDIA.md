# Portfolio media

The public Next.js server reads PORTFOLIO_API_URL on each page request. Run Express before Next.js. Configure NEXT_PUBLIC_ADMIN_API before building when changing the local API origin. Admin routes are disabled in production.

The backend uses SUPABASE_URL and SUPABASE_SECRET_KEY from its ignored .env. Never place privileged keys in the frontend. The media table stores object paths. Existing content fields store absolute public URLs. Changing projects requires updating these references.

The Media Library defaults to private uploads. Public uploads are accessible immediately even if the linked content is a draft. Private files open using temporary signed links. The picker only attaches public media. To replace a file, choose a new asset in a content form and save. Delete the previous asset from the library only after checking that it is unused. The usage check covers database media fields, not URLs pasted into article text or external websites.

The original seed snapshot references local files. For a fresh database, restore the original public directory from the separate local archive, then run npm run media:import -- <archive-directory> for a dry run. Only after reviewing the referenced files for public access, append --apply. This imports local references, creates missing buckets, verifies public downloads, and atomically updates matching fields. Run it only for reviewed, public content. Private archives are managed separately. Back up both database and storage before changing environments.
