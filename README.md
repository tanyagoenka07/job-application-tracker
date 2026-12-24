# Job application tracker with AI resume matching

Reads job emails from Gmail, shows where every application stands, and checks how well a resume matches a job description before you apply.

- **Automatic tracking.** Finds confirmations, test links, interview invitations, offers and rejections in Gmail (LinkedIn, Naukri, Indeed, Internshala, company sites) and turns them into one timeline per application.
- **Resume match.** Paste a job description to get a score, the gaps, and edits to make. The score updates as you tick off changes.
- **Google Sheet backup.** Two-way: edit a cell or add a row in the sheet and it comes back to the tracker.

Built with React, Node.js, Express, MongoDB, JWT login, the Gmail and Google Sheets APIs, and the Claude API.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm start
```

Open http://localhost:4000 and create an account. On Windows you can double-click `start.bat` instead.

No database setup is needed. The first start downloads MongoDB, and your data is kept in `server/.data`. To use MongoDB Atlas, set `MONGODB_URI`.

Everything works at this point except Gmail, the Google Sheet and AI matching. To turn those on, copy `server/.env.example` to `server/.env` and fill it in as described below. Restart the app after each change.

## Connect Google

This takes about ten minutes, once.

1. Open the [Google Cloud console](https://console.cloud.google.com/) with the Gmail account you apply with, and create a project.
2. Enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) and the [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com).
3. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview) and set it up: any app name, your email, and **External** as the audience.
4. Under **Audience**, add your Gmail address as a test user.
5. Under **Clients**, create a client of type **Web application** with this authorised redirect URI: `http://localhost:4000/api/google/callback`
6. Put the client ID and secret in `server/.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and restart.
7. In the app, open Settings and choose **Connect Google**. Google warns that it has not verified the app; that is expected for an app you run yourself. Tick both permissions.

While the Google project is in **Testing**, Google ends access after 7 days. The tracker then shows a Reconnect button, and nothing is lost.

The app asks for read-only Gmail access, and access only to the Drive files it creates.

## Turn on AI matching

Create a key in the [Claude Console](https://platform.claude.com/) and set `ANTHROPIC_API_KEY` in `server/.env`. This is a paid API, charged per use. Resume text, job descriptions, and job emails that the rules cannot read fully are then sent to it.

Without a key, matching compares skill names on your own computer. It is free, but it does not judge experience or reword lines.

## How it works

| Part | Where |
|---|---|
| Decide whether an email is about an application, and read company, role and stage | `server/src/emailParser.js` |
| Attach an email to the right application, never moving a stage backwards | `server/src/emailSync.js` |
| Two-way sheet sync, by comparing each cell with what was last written | `server/src/sheetSync.js` |
| Ask Claude to judge each requirement, and drop edits that name skills the resume lacks | `server/src/ai.js` |
| Matching without AI | `server/src/keywordMatcher.js` |
| Score formula, shared by server and client | `shared/scoring.js` |

The model never picks the score. It marks each requirement as met, partly met or missing, and the formula weighs must-haves three times as much as nice-to-haves.

Google refresh tokens are encrypted with AES-256-GCM. Login uses a JWT in an HTTP-only cookie.

## Develop

```
npm run dev              # pages on http://localhost:5173, API on 4000
npm test                 # uses stand-ins for Google and Claude, no accounts needed
npm run seed -w server   # demo account with made-up data (stop the app first)
```

To put it online, set the variables listed at the end of `server/.env.example`, add `https://your-address/api/google/callback` as a redirect URI, and have a scheduler call `/api/cron/sync` with the header `Authorization: Bearer <CRON_SECRET>`.
