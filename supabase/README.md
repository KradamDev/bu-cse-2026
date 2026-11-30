# Supabase setup — chat and accounts

Two files matter here. `schema.sql` builds the database; the site's config
points at the project.

## Run the schema

1. Open your project → **SQL Editor** → **New query**.
2. Paste the whole of `schema.sql`.
3. Press **Run**.
4. Then set the invite code yourself, in a second query — it is not in the
   file, because this repository is public:

   ```sql
   insert into public.invite_codes (code, max_uses)
   values ('your-code-here', 80);
   ```

Safe to run again later: every statement checks for what it is about to
create, and policies are dropped before being recreated.

## Check it worked

In **Table Editor** you should see three tables:

| Table | Holds | Rows after setup |
| --- | --- | --- |
| `invite_codes` | the code that admits a classmate | 1 |
| `profiles` | one row per classmate: name, batch, role | 0 |
| `messages` | the chat, text only | 0 |
| `pins` | one private pin per classmate | 0 |
| `reports` | flagged messages, read by you and admins | 0 |

Empty `profiles` and `messages` is success at this stage.

## Project details

| | |
| --- | --- |
| Project ID | `xlmcmrvgovitxavemqlq` |
| API URL | `https://xlmcmrvgovitxavemqlq.supabase.co` |
| Key type | publishable (`sb_publishable_…`) |

The API URL is the project id followed by `.supabase.co`. The dashboard URL
in the browser is not the one the site talks to.

## Settings that are not in the schema

These are dashboard toggles, not SQL:

- **Authentication → Sign In / Providers → Email**: turn **Confirm email**
  off. Without an SMTP server, 62 confirmation mails would trickle out of a
  rate-limited sender and land in spam. With it off, signup signs you in
  immediately.
- **Authentication → URL Configuration**: set the Site URL to wherever the
  site is served, and add `http://localhost:8000` for testing.
- **Authentication → Rate limits**: leave the defaults on.

## Joining with Google

Signing in with Google carries no invite code, so the trigger cannot create a
profile. For those accounts the chat page asks for a name and the code after
sign-in and calls `claim_profile(...)`, which checks the code and writes the
profile. Password signup does not need this step — the trigger handles it from
the signup form's metadata.

## What the rules allow

The publishable key sits in the browser, so the database itself decides what
a request may do. After this schema:

- Reading profiles and messages requires a profile row — that is, a valid
  invite code at signup. An account without one sees nothing.
- A message can only be written with `sender_id` equal to the caller's own
  id, so nobody can post as someone else.
- A classmate can change their own display name and batch, and nothing else;
  `role` is changed from the dashboard.
- A message can be deleted by its author, or by an admin.
- `invite_codes` is unreadable from the browser.

## What is safe to commit

The schema is fine in the repo: it describes the tables and the rules, and
none of that is secret — row level security is designed on the assumption
that an attacker knows the schema.

The publishable key is also fine to commit. It is built to sit in a browser
and can do nothing a signed-out visitor is not allowed to do.

The invite code is in `schema.sql` for convenience, and this repository is
public — so treat the code as known. It is not a password to anything: it only
lets an account create a profile, and deleting the row closes the door again.
Rotate it if strangers appear.

One thing must never be committed: **the service_role key**, from
Settings → API. It bypasses every rule above, so it belongs on a server, never
in the site.

## Making yourself the admin

Sign up once, then run the commented statement at the bottom of the schema
with your email. That gives you the delete-anyone button.
