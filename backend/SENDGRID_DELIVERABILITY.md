# Why SendGrid Emails Go to Spam & How to Fix It

Emails land in spam mainly because **recipient servers (Gmail, Yahoo, etc.) can’t verify that you’re allowed to send from your “From” address**. Fixing that is done with **Domain Authentication** (SPF, DKIM, and optionally DMARC).

---

## Why your emails go to spam

1. **Single Sender Verification only**  
   If you only verified a single sender in SendGrid (no domain auth), there are **no SPF/DKIM DNS records**. Inboxes treat that as unverified and often put mail in spam or reject it.

2. **No Domain Authentication**  
   Without Domain Authentication, SendGrid can’t prove it’s allowed to send for your domain. Major providers (Google, Yahoo, Microsoft) require authentication for good deliverability.

3. **From address not on your domain**  
   Using a free address (e.g. `@gmail.com`) as “From” with SendGrid is discouraged and often fails DMARC checks, so it’s more likely to go to spam.

4. **Content / reputation**  
   Spammy subject lines, misleading content, or low engagement can also hurt, but the biggest lever is **authentication**.

---

## Fix: Domain Authentication (recommended)

**You need a domain you control** (e.g. `yourproduct.com`). Then:

### 1. In SendGrid

- Go to **Settings → Sender Authentication**.
- Click **Authenticate Your Domain**.
- Choose your **DNS host** (e.g. GoDaddy, Cloudflare, Namecheap).
- Enter the **domain** you’ll send from (e.g. `yourproduct.com` or a subdomain).
- SendGrid will show you **2–3 CNAME records** (and possibly instructions for Automated Security / Return Path). Copy the **Host** and **Value** (or “Points to”) for each.

### 2. At your DNS provider

- Add each CNAME exactly as SendGrid shows (Host and Value).
- Typical examples:
  - `em1234.yourproduct.com` → value SendGrid gives (e.g. `u1234567.wl.sendgrid.net`).
  - `s1._domainkey.yourproduct.com` → value for DKIM 1.
  - `s2._domainkey.yourproduct.com` → value for DKIM 2.
- Save and wait for DNS to propagate (often 5–30 minutes, sometimes up to 48 hours).

### 3. Back in SendGrid

- In Sender Authentication, click **Verify**.
- When verification succeeds, that domain is **authenticated** (SPF/DKIM are in place).

### 4. Use a “From” address on that domain

- In your app, set the “From” address to something like `noreply@yourproduct.com` or `hello@yourproduct.com` (same domain you authenticated).
- In this project, set in your env:
  - `SENDGRID_FROM=noreply@yourproduct.com`  
  or  
  - `SENDGRID_FROM=AI Counsellor <noreply@yourproduct.com>`
- Optional: set `SENDGRID_REPLY_TO` or `EMAIL_REPLY_TO` to a support address (e.g. `support@yourproduct.com`) so replies go there.
- Send a test to Gmail/Yahoo and check **Inbox** (and check spam folder once to confirm it’s not there).

---

## Optional: DMARC (extra trust)

After Domain Authentication works:

- Create a TXT record: `_dmarc.yourproduct.com`
- Value (start with monitoring only):  
  `v=DMARC1; p=none; rua=mailto:you@yourproduct.com`
- Later you can move to `p=quarantine` or `p=reject` after you’re happy with reports.

---

## Checklist

- [ ] Domain Authentication completed in SendGrid (CNAMEs added and **Verify** shows success).
- [ ] `SENDGRID_FROM` is an email **on that domain** (e.g. `noreply@yourproduct.com`).
- [ ] No “From” using Gmail/Yahoo/Outlook address when sending via SendGrid.
- [ ] Subject lines and content are clear and not misleading (good for reputation).

---

## References

- [SendGrid: Why Are My Emails Going to Spam?](https://sendgrid.com/en-us/blog/why-are-my-emails-going-to-spam)
- [SendGrid: How to Authenticate Your Email in 5 Steps](https://sendgrid.com/en-us/blog/how-to-authenticate-your-email-in-5-steps)
- [Twilio: Set Up Domain Authentication](https://twilio.com/docs/sendgrid/ui/account-and-settings/how-to-set-up-domain-authentication)
