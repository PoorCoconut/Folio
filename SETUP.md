# Setting up Folio with Supabase

Folio works without any setup: everyone starts as a **guest**, and a guest's boards (including pictures
and videos) are kept in their own browser. Setting up Supabase adds **accounts**, so boards are saved in
a database and follow people to any device.

Guests who later sign in are offered to bring their guest boards into their account.

## 1. Create the project

1. Sign in at <https://supabase.com> and create a new project. Pick a region near your users.
2. Wait for it to finish starting up.

## 2. Create the tables

1. In the project, open **SQL Editor** and choose **New query**.
2. Paste the whole of `supabase/schema.sql` and press **Run**.

It creates the tables, switches on Row Level Security, adds the policies, and creates a private storage
bucket called `media`. It is safe to run again.

## 3. Check the sign-in settings

Under **Authentication**:

- **Providers > Email** must be enabled (it is by default).
- **Confirm email**: while building, turn this **off** so new accounts can sign in at once. When it is on,
  people get a link by email and must click it before signing in, and Folio tells them so.
- **URL Configuration**: set **Site URL** to where Folio runs (for example `http://localhost:5000` while
  developing, and your real address once deployed), and add the same under **Redirect URLs**.
  Confirmation emails link back to this address.

## 4. Connect Folio

Open **Project Settings > API** (or **Connect**) and copy:

- the **Project URL**, like `https://abcdefgh.supabase.co`
- the **anon public** key, or the newer **publishable** key

Put them in `wwwroot/appsettings.json`:

```json
{
  "Supabase": {
    "Url": "https://abcdefgh.supabase.co",
    "AnonKey": "eyJ..."
  }
}
```

Restart `dotnet run`. A **Sign in** button now appears in the top right. Use **Create an account**,
make a board, then look in Supabase under **Table Editor** (`boards`, `blocks`) and **Storage** (`media`)
to see it arrive.

> Never put the `service_role` key, a database password, or an access token anywhere in this project.
> Only the public key belongs here. It is safe in a web app because Row Level Security decides what
> each person can read and write.

## What "guest" means

- Boards are stored in the browser's IndexedDB, on that device only. Clearing site data removes them.
- Nothing about guests is sent to Supabase.
- Signing in switches to the account's boards. Signing out switches back to the guest's boards.

## Limits worth knowing (free plan)

- Check **Storage > Settings** for the maximum upload size. On the free plan it is 50 MB, which is why
  Folio limits videos to 50 MB.
- Check your project's storage and bandwidth quota on the pricing page. Pictures are uploaded with a small
  thumbnail so boards load quickly.
- Deleting a block does not delete its file from storage yet, so unused files can build up.
- Free projects may pause after a period with no use. Open the dashboard to wake one.

## Deploying (Cloudflare)

```
dotnet publish -c Release -o publish
```

Upload the contents of `publish/wwwroot` as a static site. Make unknown paths serve `index.html` (single
page app), so links like `/board/...` and `/login` work. Then add the live address to **Site URL** and
**Redirect URLs** in step 3.

## Troubleshooting

| What you see | Likely cause |
|---|---|
| No Sign in button | URL or key missing from `wwwroot/appsettings.json`, or the app was not restarted |
| "Invalid login credentials" | Wrong password, or the email has not been confirmed |
| "Not found. Has the database been set up..." | `supabase/schema.sql` has not been run |
| "permission denied for table boards" | The grants are missing; run the latest `supabase/schema.sql` again |
| "new row violates row-level security policy" | The SQL ran partly; run `supabase/schema.sql` again |
| Boards load but pictures are blank | The `media` bucket is missing; run the SQL again |
| Upload fails for large files | Over the storage upload limit (Storage > Settings) |
