# Supabase setup — chat and accounts

Two files matter here. `schema.sql` builds the database; the site's config
points at the project.

## Run the schema

1. Open your project → **SQL Editor** → **New query**.
2. Paste the whole of `schema.sql`.
3. Before running, change the invite code near the bottom from
   `BU-CSE-2026-CHANGE-ME` to something only your class would know.
4. Press **Run**.

Safe to run again later: every statement checks for what it is about to
create, and policies are dropped before being recreated.

## Check it worked

In **Table Editor** you should see three tables:

| Table | Holds | Rows after setup |
| --- | --- | --- |
| `invite_codes` | the code that admits a classmate | 1 |
| `profiles` | one row per classmate: name, batch, role | 0 |
| `messages` | the chat, text only | 0 |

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

## Making yourself the admin

Sign up once, then run the commented statement at the bottom of the schema
with your email. That gives you the delete-anyone button.
