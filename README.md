# Synergasia

A student counseling and profile management app with four roles: developer, admin, counselor and student.

## Run it locally

### 1. Install the prerequisites

- [Node.js](https://nodejs.org/) 20.19 or later
- [PostgreSQL](https://www.postgresql.org/download/) 14 or later, installed and running. Note the password you set for the `postgres` user during installation.
- Git, or download the repository as a ZIP from GitHub
- An internet connection. The server contacts replit.com when it starts, even locally.

### 2. Get the code and install dependencies

```bash
git clone https://github.com/JaiBhandari/Synergasia.git
cd Synergasia
npm install --legacy-peer-deps
```

`--legacy-peer-deps` is required: two dependencies have not yet declared support for React 19.

### 3. Create your `.env` file

macOS or Linux:

```bash
cp .env.example .env
```

Windows (PowerShell):

```powershell
Copy-Item .env.example .env
```

Open `.env` and set these values:

| Variable | What to put |
| --- | --- |
| `DATABASE_URL` | `postgresql://postgres:YOUR_PASSWORD@localhost:5432/synergasia` |
| `SESSION_SECRET` | A random string |
| `ENCRYPTION_KEY` | A different random string |

Run this once for each random string:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Leave the other values as they are. If your Postgres password contains characters such as `@`, `:`, `/` or `#`, [percent-encode](https://developer.mozilla.org/en-US/docs/Glossary/Percent-encoding) them in `DATABASE_URL` (`@` becomes `%40`).

Set `ENCRYPTION_KEY` before the next step and don't change it afterwards. Names and emails are encrypted with it, so existing accounts stop working if it changes.

### 4. Initialize the database

```bash
npm run setup:local
```

This runs three steps, which you can also run one at a time:

| Command | What it does |
| --- | --- |
| `npm run db:create` | Creates the `synergasia` database if it doesn't exist |
| `npm run db:push:local` | Creates or updates the tables from `shared/schema.ts` |
| `npm run db:seed` | Adds the test accounts and sample data |

### 5. Start the app

```bash
npm run dev:local
```

Open <http://localhost:5000/login>. Use `dev:local` rather than `dev`: it loads your `.env` file and works on Windows.

## Test logins

| Role | Name | Email | Password |
| --- | --- | --- | --- |
| Developer | Developer Admin | `developer@synergasia.com` | `dev123` |
| Admin | Alex Morgan | `test.admin@synergasia.com` | `Test@1234` |
| Counselor | Priya Shah | `test.counselor@synergasia.com` | `Test@1234` |
| Student | Maya Chen | `test.student@synergasia.com` | `Test@1234` |
| Student | Omar Haddad | `test.student2@synergasia.com` | `Test@1234` |

The counselor and both students belong to the test admin. Maya has sample profile data, activities, tasks and a university shortlist.

These passwords are public, so use them for local testing only. With a local database, the dev server accepts connections from your own computer only. Setting `HOST=0.0.0.0` in `.env` exposes it to your network, including these logins.

The server also adds any missing test accounts each time it starts, unless `NODE_ENV` is `production` or `PROD_DATABASE_URL` is set. An archived test admin is left in the archive so you can restore it. The developer account is created only when the database is on `localhost`.

## Who manages whom

```
Developer
└── Admins
    ├── Counselors
    └── Students (each assigned to a counselor)
```

| Role | Can manage |
| --- | --- |
| Developer | Admin accounts: create, edit (including password resets), archive and restore. Also sees platform totals and system settings. |
| Admin | Their own counselors and students: create, edit, archive and restore. Also profile fields, tasks, universities and the planner. |
| Counselor | The students assigned to them |
| Student | Their own profile, activities, tasks and documents |

The developer does not edit counselors or students directly. Those are managed by the admin they belong to.

### Try the whole chain

1. Log in as the developer and open **Admin Management**. Create an admin and choose their password.
2. Log out and log in as that admin. Add a counselor under **Counselors**.
3. Add a student under **Students** and assign them to the counselor.
4. Log in as the counselor or student with the passwords you set.

## Archiving and restoring accounts

Deleting an account archives it. Nothing is erased straight away: the person can no longer log in, and their records are hidden.

| Who is archived | Archived by | Restored from |
| --- | --- | --- |
| Student or counselor | Their admin | The admin's **Archives** page |
| Admin, with all their counselors and students | The developer | **Admin Management**, **Archived Admins** tab |

To restore an account, confirm its original email address.

- Restoring an admin also restores everyone archived along with them. Accounts the admin had archived earlier stay archived.
- A counselor must have no active students before they can be archived.
- An archived email address can be used for a new account. The old account can't be restored while another account uses that address.

**After 6 months**, an account that hasn't been restored is cleared permanently: name, email, phone number and password, plus a student's profile answers, activities, tasks, documents (including the uploaded files) and university list, and the account's messages, planner events, notifications and Google Calendar connection. An anonymous placeholder record remains. The server checks when it starts and every hour after that. To change the period, edit `ARCHIVE_RETENTION_MONTHS` in `shared/retention.ts`.

Accounts deleted before this feature was added had their email erased at the time, so they can't be restored.

## Deploying to production

- Set `SESSION_SECRET` and `ENCRYPTION_KEY` to long random values and keep them out of Git.
- The published test passwords are refused when `NODE_ENV` is `production` or `PROD_DATABASE_URL` is set.
- To create or reset the developer account on a hosted database, supply your own password of at least 12 characters:

  ```bash
  DEVELOPER_PASSWORD="a-long-private-password" npx tsx setup-developer.ts
  ```

  `DATABASE_URL` and `ENCRYPTION_KEY` must match the ones the server uses.
- Never commit `.env`, the `uploads/` folder, session cookie files or screenshots containing real data.

## Reset the database

This erases all local data. Stop the server, drop the database, then set it up again:

```bash
psql -U postgres -c "DROP DATABASE synergasia;"
npm run setup:local
```

On Windows, if `psql` isn't found, use its full path, for example `& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "DROP DATABASE synergasia;"`.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `ERESOLVE` errors during install | Run `npm install --legacy-peer-deps` |
| `password authentication failed` | Check the username and password in `DATABASE_URL` |
| `ECONNREFUSED ... 5432` | Start the PostgreSQL service |
| `Environment variable REPLIT_DOMAINS not provided` | Copy the values from `.env.example` and start with `npm run dev:local` |
| Port 5000 is already in use (common on macOS because of AirPlay Receiver) | Add `PORT=5001` to `.env` and open that port instead |
| `Invalid credentials` for a test login | If the account is archived, restore it. Otherwise run `npm run db:seed`, which adds the developer and test admin if they are missing. After changing `ENCRYPTION_KEY` or a test password, reset the database. |
| `Too many requests` | The server limits logins to 100 per 15 minutes. Restart it. |

## Running the tests

With the app running on port 5000, open a second terminal:

```bash
npx vitest run
```

The tests create their own data in your database. They log in many times, so restart the server before running them again.

## Optional integrations

Google Calendar sync needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`. The app runs without them.

## License

See [LICENSE](LICENSE).
