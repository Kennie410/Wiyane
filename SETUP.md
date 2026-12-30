# MyMusic setup guide

This is a static HTML/CSS/JavaScript frontend backed by Supabase Auth, PostgreSQL and Storage. It does not require a separate application server. You do need your own Supabase project and must complete the setup below before the site can upload or save data.

## 1. Create a Supabase project

1. Create a project in the Supabase dashboard.
2. Open **Project Settings → API** (or the project's API keys page).
3. Copy the **Project URL** and the **publishable key**. The older `anon` key also works if your dashboard still shows it.
4. Open `app.js` and replace:

```js
const SUPABASE_URL = 'https://eslmifxbpoazfsivlabl.supabase.co/rest/v1/';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_isLKTlklAKEZNRerEF9Rqg_cf9oeHlv';
```

Use only the publishable/anon key in this browser app. **Never put a `service_role` or secret key in `app.js`, HTML, or any public repository.** The publishable key is designed for browser use when Row Level Security is correctly configured.

## 2. Create database tables and policies

1. In Supabase, open **SQL Editor → New query**.
2. Paste the complete contents of `supabase.sql`.
3. Run the query and confirm it completes successfully.

The SQL creates songs, likes, playlists and playlist-song tables, RLS policies, the view-count function, and the two public media buckets. Public buckets mean uploaded audio and cover images can be accessed by anyone with their URLs. Do not upload private or unlicensed media.

## 3. Create the first administrator

1. Run the site locally and use **Sign in → Create an account** with an email you control.
2. Confirm the email if email confirmation is enabled for the project.
3. In Supabase Dashboard, open **Authentication → Users** and select that user.
4. Edit the user's **app_metadata** (not user_metadata) to include:

```json
{"role":"admin"}
```

5. Save, then sign out and sign back in on MyMusic. The Admin studio should now be available.

Only a project owner/admin should change `app_metadata`. Do not add an admin-role editing feature to the public website. New signups are ordinary listener accounts.

## 4. Run the website

Because `app.js` uses JavaScript modules, serve the folder through a local web server instead of opening `index.html` as a `file://` URL.

With Python installed, open a terminal in this folder and run:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000` in your browser. You can also deploy the folder to any static web host that serves HTML, CSS and JavaScript over HTTPS.

## 5. Upload music

1. Sign in as the administrator.
2. Open **Admin studio**.
3. Enter the song title, artist and genre.
4. Choose an audio file (up to 50 MB) and optional artwork (up to 5 MB).
5. Choose whether it is featured and whether downloads are allowed.
6. Select **Upload and publish**.

The browser uploads files to Supabase Storage and then inserts the song metadata into PostgreSQL. If the metadata insert fails after the file upload, an unused file may remain in Storage; remove it from the Storage dashboard if necessary.

## Important production notes

- **Downloads and copyright:** enable downloads only for music you own or are authorized to distribute. A public Storage bucket exposes files to anyone who has the URL; the download checkbox is a user-interface preference, not a DRM or anti-copy system.
- **File size:** this starter uses standard browser uploads and limits audio to 50 MB. For larger audio files, use Supabase resumable/TUS uploads and configure appropriate limits.
- **Admin access:** authorization is enforced by PostgreSQL RLS and Storage policies using the trusted JWT `app_metadata.role` claim. Hiding admin controls in the UI is not the security boundary.
- **Likes/playlists:** require a listener account. Users can read and manage only their own likes and playlists.
- **Views:** the RPC increments views when playback begins. It is not fraud-proof analytics; a production service should add abuse/rate controls.
- **Public media:** audio and artwork buckets are public to support simple streaming. If you need private media, change the bucket design and use authenticated playback or short-lived signed URLs.
- **Email authentication:** configure your Supabase Auth email templates, allowed redirect URLs and SMTP settings before public launch.
- **Backups and moderation:** configure database backups, review uploaded content, and add a takedown/contact process before accepting uploads from multiple contributors.

## Files

- `index.html` — application structure and dialogs.
- `styles.css` — responsive dark interface.
- `app.js` — Supabase connection, auth, music library, player, likes, playlists and admin uploads.
- `supabase.sql` — schema, RLS and Storage policies.
