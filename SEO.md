# PlexShield SEO checklist

## Already done in the code (v0.10)
- Keyword-focused title and description, canonical URL, Open Graph and Twitter cards, social image (`public/og.png`).
- Structured data (JSON-LD): WebApplication, Organization, FAQPage on the home page; Article, FAQPage and BreadcrumbList on each guide.
- Visible, crawlable text and FAQ on the home page.
- Six guides and a hub page at `/guides`, each linking back to the checker.
- `sitemap.xml` and `robots.txt` (the API is excluded from indexing).
- Clean URLs, fast static pages, mobile friendly.

## Added in v0.10.1 for AI search and answer engines
- `llms.txt` and `llms-full.txt`: a clean summary and full text for AI assistants (an emerging convention, not a guarantee).
- `robots.txt` explicitly welcomes search and AI crawlers (OpenAI, Anthropic, Perplexity, Google, Apple, Bing) and keeps `/api/` out. Remove a bot from the list if you do not want it.
- Answer-first guides: every guide opens with a "Short answer" that assistants can quote.
- Trust and entity pages: About, Methodology (`/how-it-works`), Glossary, Changelog.
- Dataset schema for the open threat list, DefinedTermSet for the glossary, Article, FAQ and Breadcrumb schema.
- Security headers, IndexNow key file and `scripts/indexnow.sh`.

## You must do these (the code cannot)
0. **After each deploy,** run `sh scripts/indexnow.sh` in Termux to notify Bing and other IndexNow engines (Bing feeds several AI assistants).
1. **Google Search Console:** add `shield.afriplexlab.xyz` (Domain property verifies with a DNS TXT record, which you can add in Vercel > Domains > DNS Records). Then submit `https://shield.afriplexlab.xyz/sitemap.xml`.
2. **Bing Webmaster Tools:** import the site from Google Search Console.
3. **Backlinks (the biggest ranking factor):** link to the site from your GitHub repo About box, X profile, Telegram, your Superteam profile, and any Solana directories you qualify for.
4. **Share each guide** on X and Solana communities. Real visits and links help pages get found.
5. **Keep publishing:** one new useful guide every week or two, based on real questions people ask.
6. **Check Search Console monthly:** see which searches show your pages and improve those pages.

Rankings are never guaranteed. A new site usually takes weeks to months, and popular searches (like "Solana token checker") are competitive. Long, specific guides tend to rank first.
