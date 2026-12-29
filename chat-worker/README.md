# The site's chat assistant

The homepage has a chat panel (`../chat.js`). The model behind it is Groq's free
tier. Because the site is static, the Groq key lives in a small Cloudflare
Worker (`worker.js`) instead of in the page. Both services are free and neither
asks for a card.

The panel stays hidden on the live site until the Worker's address is filled in
(step 3), so the order below is safe.

## 1. Get a Groq key (about 2 minutes)

1. Sign up at <https://console.groq.com>.
2. Open **API Keys**, create a key, and copy it. It starts with `gsk_`.
   Treat it like a password: paste it only into Cloudflare in step 2.

## 2. Create the Worker (about 5 minutes)

1. Sign up at <https://dash.cloudflare.com>.
2. **Workers & Pages → Create → Worker**. Name it `dja-chat` and deploy the
   placeholder.
3. **Edit code**, delete what is there, paste all of `worker.js`, and **Deploy**.
4. **Settings → Variables and Secrets**, add:

   | Type   | Name              | Value                                                              |
   |--------|-------------------|--------------------------------------------------------------------|
   | Secret | `GROQ_API_KEY`    | the `gsk_...` key                                                  |
   | Text   | `ALLOWED_ORIGINS` | `https://davidjeremieanand.com,https://www.davidjeremieanand.com`  |
   | Text   | `SITE_URL`        | `https://davidjeremieanand.com`                                    |

5. Copy the Worker's address. It looks like
   `https://dja-chat.<your-subdomain>.workers.dev`.

Opening that address in a browser should show `{"ok":true}`.

## 3. Point the site at it

In `index.html`, near the bottom, put the address in the script tag:

```html
<script src="chat.js?v=1" defer data-endpoint="https://dja-chat.<your-subdomain>.workers.dev"></script>
```

Commit and push. The launcher appears in the bottom-right corner of the site.

## What the assistant knows

The Worker reads `https://davidjeremieanand.com/llms.txt` (refreshed hourly) and
answers only from it. To change what the assistant says, edit `llms.txt` and
push; there is nothing to redeploy.

## Limits, and what happens at them

- Groq's free tier allows a limited number of requests per minute and per day
  (check **Settings → Limits** in the Groq console for your account). When it is
  used up the panel says the model is at its limit and offers the email address.
  There is no bill: the free tier simply stops answering until it resets.
- The Worker answers only requests coming from the site, keeps each
  conversation short, caps the answer length, and allows about six questions a
  minute per visitor.
- To try a different model, add a Text variable `MODEL` with any chat model id
  from <https://console.groq.com/docs/models>. The default is
  `openai/gpt-oss-20b`.

## Testing locally

Add a Text variable `ALLOW_LOCAL` = `1` to the Worker and the panel will also
work from `http://127.0.0.1` when the script tag's `data-endpoint` points at
the Worker. Remove the variable when you are done.
