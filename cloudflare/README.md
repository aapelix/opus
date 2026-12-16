# Cloudflare Workers

- `site`: every page, from files built in advance
- `engine`: search, suggestions, Esimerkit searches and Tyhmennys (Go as WebAssembly)

Both keep a copy of their files in a Durable Object near Finland, because rarely used static
files take about 250 ms to fetch. After a deploy the objects copy the changed files in the
background and read the rest straight from the static files until they are done.

Needs the Workers Paid plan ($5/month). The engine is always awake, which uses about 332,000 of
the plan's 400,000 GB-s of Durable Object time each month.

## Deploy

    npx wrangler@4.173.1 login
    make deploy

The address is set in `site/wrangler.jsonc`.

## Local

    make workers
    CHOKIDAR_USEPOLLING=1 npx wrangler@4.173.1 dev -c cloudflare/site/wrangler.jsonc -c cloudflare/engine/wrangler.jsonc
