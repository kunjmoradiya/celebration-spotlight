# Celebration Spotlight for Vercel

This is a small preview of the existing celebration website. The original local database, passwords, uploads, access codes, OAuth credentials and payment keys are excluded. The new deployment starts empty. Keep your original local installation and data.

## Updating a failed deployment

Extract this release into a fresh directory. Keep the folders intact. Open the directory containing vercel.json and check that these paths exist.

    api/spotlight.js
    lib/handler.mjs
    lib/index.html
    public/celebrate.js
    package.json
    package-lock.json
    vercel.json

If using GitHub, commit the extracted files to the branch connected to Vercel. Replace the old api/spotlight.mjs entry with api/spotlight.js and update vercel.json in the same commit. Keep the rest of the api, lib and public directories together. Verify these files in the GitHub file list after pushing. Vercel’s Root Directory should point to the folder containing vercel.json. If these files are at the repository root, keep the default root. Choose the Other framework preset. Trigger a deployment of the new commit.

If Vercel still mentions api/spotlight.mjs in a build error, it is reading the old configuration. Check the deployed commit and the Root Directory. The new configuration refers only to api/spotlight.js.

## 1. Deploy the preview

1. Extract the ZIP to its own folder. The folder containing `vercel.json`, `package.json`, `api`, `lib` and `public` is the project root.
2. With Node.js 24 and npm installed, open a terminal in that folder and run `npx vercel@latest --prod`. Sign in and link your existing Vercel project, or create one on the first deployment. Choose the current directory and the **Other** framework preset. Accept the configuration in the archive. Leave the build command empty and use the included public output directory.
3. Alternatively, push the extracted files to a private Git repository and import it in [Vercel](https://vercel.com/new). Select that same root directory. Leave the install command at the default. Never upload your local database or a file of secrets.
4. Open the stable production domain on HTTPS. The homepage, auction rooms, plan prices, memory wall, private access form and policies should load. A read-only notice is expected at this stage. Opening the HTML file from disk will bypass the server.

## 2. Enable accounts and uploads for a small test

1. Create a dedicated **private** Blob store from the Vercel project's Storage area. Connect it to Production and confirm that the server environment has `BLOB_READ_WRITE_TOKEN`. If needed, create a read-write token for this private store. Never share this store between independent deployments.
2. In **Settings → Environment Variables**, set `ORIGIN` to the exact HTTPS production address, such as `https://your-site.vercel.app`. Use the stable alias, with no trailing slash, page path or query string. Other domains remain read-only.
3. Create a fresh `MEMORY_KEY` once with this local command. Paste the output into a sensitive Production environment variable. Keep a separate, secure backup. Losing or replacing the key prevents access to previously stored data.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

4. Run the command a second time for an independent `CRON_SECRET`. Set it in Production to enable the protected daily maintenance job. Keep secrets out of client-side variables, Git, screenshots and chat.
5. Redeploy after changing environment variables. Open the configured domain and check `/state`. Look for `"readOnly":false`. If it is true, check the three storage settings and domain. If it returns 503, check the store access, token and encryption key before retrying. Never reset the key as a troubleshooting step.

## 3. Optional Google sign-in and administration

- Revoke the old Google OAuth client secret that was shared in chat. Create a replacement in [Google Auth Platform](https://console.cloud.google.com/auth/clients). Use a web application client.
- Add the exact `ORIGIN` as an authorized JavaScript origin and append `/callback` for the authorized redirect URI. For example, use `https://your-site.vercel.app/callback`.
- Set `GOOGLE_ID` and `GOOGLE_SECRET` in the Vercel Production environment. Set `ADMIN_EMAIL` to the exact Google email of the trusted administrator. Redeploy.
- Use **Continue with Google** for that address. Only an account verified through Google can receive the administrator role. Do this before creating any password account with the same email. Change or remove `ADMIN_EMAIL` and redeploy to change or revoke the role.
- Open **Dashboard** to check auction administration, booking prices and memory management. Customers can use email and password without configuring Google. Password registration does not verify mailbox ownership.

## 4. Verify the deployment

- Use a test account and a non-sensitive photograph. Sign out and sign in again. Confirm the account persists across a reload.
- Publish a public memory with consent. Check its visibility in a separate signed-out window. Change it to a private draft. Check that it disappears from the public wall and that the old media link no longer works for a guest. Delete the test record.
- Check that an invalid private code is rejected. An unpaid draft must have no active code. A non-admin account must have no admin controls.
- Check the price of a plan, change it in booking administration and verify the updated price on a fresh page. Restore the original amount.
- Verify the daily cron in the Vercel project. Review usage and enable deployment protection or restrict access to trusted testers while testing.

## Operating limits

- This package is intended for a small pilot. The function reads a private encrypted SQLite snapshot per data request and uses conditional writes. Each request has its own temporary database. A conflicting save returns an error. Refresh and retry. The snapshot limit is 32 MiB across the site. Each request and individual media upload is limited to 4 MiB. Public memory media totals up to 12 MiB per memory. Private draft packages default to 10 and 16 MiB. The admin can set a package limit up to 16 MiB. There is no automated backup.
- Every data request evaluates time-based visibility on the server. The daily job is scheduled for 18:30 UTC, midnight in India. Vercel can run it later. The browser refreshes visible pages periodically. Email delivery is paused. This preview does not provide precise background auction settlement or payment processing.
- Dodo Payments is deferred. No live money, paid placements, paid bidding, refunds or private sharing codes can be activated in this build. Adding a payment key alone will not enable checkout.
- Before serving real customers, use transactional managed storage and separate private media storage, tested backups, shared rate limits, reliable scheduled workers, verified payment webhooks and payment reconciliation. Complete the operator, contact and grievance information in `lib/policies.html`, review retention and terms, and test your real integrations. The current terms are preview text.

[Vercel Node.js functions](https://vercel.com/docs/functions/runtimes/node-js) · [Private Blob storage](https://vercel.com/docs/vercel-blob/using-blob-sdk) · [Cron jobs](https://vercel.com/docs/cron-jobs) · [Project environment variables](https://vercel.com/docs/environment-variables)

